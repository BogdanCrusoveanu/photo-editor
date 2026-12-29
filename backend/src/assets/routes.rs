use std::path::PathBuf;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::multipart::{Field, MultipartRejection};
use axum::extract::{DefaultBodyLimit, Multipart, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio_util::io::ReaderStream;
use ts_rs::TS;

use crate::assets::{decode, list, name, storage, storage_used};
use crate::auth::AuthUser;
use crate::db;
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::state::AppState;

const MAX_FILE_BYTES: usize = 25 * 1024 * 1024;
/// The file, and the other fields and boundaries around it.
const MAX_BODY_BYTES: usize = 26 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
#[ts(export)]
pub enum AssetKind {
    /// A photo the user added.
    Upload,
    /// A PNG made in the app.
    Cutout,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Asset {
    pub id: String,
    pub kind: AssetKind,
    pub name: String,
    pub mime: String,
    pub byte_size: i64,
    pub width: i64,
    pub height: i64,
    /// The original of a cutout.
    pub source_asset_id: Option<String>,
    pub created_at: i64,
}

/// The fields of the multipart body.
struct Upload {
    bytes: Vec<u8>,
    sha256: String,
    file_name: Option<String>,
    name: Option<String>,
    kind: AssetKind,
    source_asset_id: Option<String>,
}

#[derive(Deserialize)]
struct Rename {
    name: String,
}

/// The routes under `/api/assets`.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/",
            post(upload)
                .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
                .get(list::list),
        )
        .route("/{id}", get(show).patch(rename).delete(remove))
        .route("/{id}/file", get(file))
        .route("/{id}/thumb", get(thumbnail))
}

async fn upload(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    multipart: Result<Multipart, MultipartRejection>,
) -> Result<(StatusCode, Json<Asset>), ApiError> {
    let upload = read(multipart?).await?;

    if let Some(source) = &upload.source_asset_id
        && find(&state, &user.id, source).await?.is_none()
    {
        return Err(invalid("sourceAssetId", "There is no such photo."));
    }
    if upload.kind == AssetKind::Upload
        && let Some(existing) = find_upload(&state, &user.id, &upload.sha256).await?
    {
        return Ok((StatusCode::OK, Json(existing)));
    }

    let byte_size = upload.bytes.len() as i64;
    let quota = i64::try_from(state.config.user_quota_bytes()).unwrap_or(i64::MAX);
    if storage_used(&state.db, &user.id)
        .await?
        .saturating_add(byte_size)
        > quota
    {
        return full(&state, &user.id, upload.kind, &upload.sha256).await;
    }

    // The permit goes into the task, which runs on even if the client goes away.
    let permit = Arc::clone(&state.decoding)
        .acquire_owned()
        .await
        .map_err(ApiError::internal)?;
    let bytes = upload.bytes;
    let (bytes, decoded) = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let decoded = decode::decode(&bytes);
        (bytes, decoded)
    })
    .await
    .map_err(ApiError::internal)?;
    let decoded = decoded?;

    let asset = Asset {
        id: db::new_id(),
        kind: upload.kind,
        name: name::choose(upload.name.as_deref(), upload.file_name.as_deref()),
        mime: decoded.mime.to_owned(),
        byte_size,
        width: decoded.width.into(),
        height: decoded.height.into(),
        source_asset_id: upload.source_asset_id,
        created_at: db::now_ms(),
    };
    let data_dir = &state.config.data_dir;
    storage::write(data_dir, &user.id, &asset.id, &bytes, &decoded.thumbnail)
        .await
        .map_err(ApiError::internal)?;

    let name_key = name::name_key(&asset.name);
    // Other uploads may have filled the storage since it was checked, so the insert checks again.
    let inserted = sqlx::query!(
        "INSERT INTO assets (id, user_id, source_asset_id, kind, name, name_key, mime, byte_size,
                             width, height, sha256, created_at)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
         WHERE (SELECT COALESCE(SUM(byte_size), 0) FROM assets WHERE user_id = $2)
             + (SELECT COALESCE(SUM(byte_size), 0) FROM fonts WHERE user_id = $2) + $8 <= $13",
        asset.id,
        user.id,
        asset.source_asset_id,
        asset.kind,
        asset.name,
        name_key,
        asset.mime,
        asset.byte_size,
        asset.width,
        asset.height,
        upload.sha256,
        asset.created_at,
        quota,
    )
    .execute(&state.db)
    .await;

    match inserted {
        Ok(done) if done.rows_affected() == 1 => Ok((StatusCode::CREATED, Json(asset))),
        refused => {
            storage::delete(data_dir, &user.id, &asset.id).await;
            match refused {
                Ok(_) => full(&state, &user.id, upload.kind, &upload.sha256).await,
                // The same photo was uploaded at the same time, and the other request won.
                Err(error)
                    if error
                        .as_database_error()
                        .is_some_and(|error| error.is_unique_violation()) =>
                {
                    let existing = find_upload(&state, &user.id, &upload.sha256)
                        .await?
                        .ok_or_else(|| ApiError::internal(error))?;
                    Ok((StatusCode::OK, Json(existing)))
                }
                Err(error) => Err(ApiError::internal(error)),
            }
        }
    }
}

/// The answer when there is no room. The same photo may have been uploaded at the same time and
/// taken the last of it, and then that one is the answer.
async fn full(
    state: &AppState,
    user_id: &str,
    kind: AssetKind,
    sha256: &str,
) -> Result<(StatusCode, Json<Asset>), ApiError> {
    if kind == AssetKind::Upload
        && let Some(existing) = find_upload(state, user_id, sha256).await?
    {
        return Ok((StatusCode::OK, Json(existing)));
    }
    Err(ApiError::QuotaExceeded)
}

async fn read(mut multipart: Multipart) -> Result<Upload, ApiError> {
    let mut file = None;
    let mut name = None;
    let mut kind = AssetKind::Upload;
    let mut source_asset_id = None;

    while let Some(field) = multipart.next_field().await? {
        match field.name() {
            Some("file") if file.is_none() => file = Some(read_file(field).await?),
            Some("name") => name = Some(field.text().await?),
            Some("kind") => {
                kind = match field.text().await?.as_str() {
                    "upload" => AssetKind::Upload,
                    "cutout" => AssetKind::Cutout,
                    _ => return Err(invalid("kind", "Use upload or cutout.")),
                }
            }
            Some("sourceAssetId") => source_asset_id = Some(field.text().await?),
            _ => {}
        }
    }

    let (bytes, sha256, file_name) = file.ok_or_else(|| invalid("file", "Choose a file."))?;
    Ok(Upload {
        bytes,
        sha256,
        file_name,
        name,
        kind,
        source_asset_id,
    })
}

/// The bytes of the file, their SHA-256 in hex, and the file name. Stops at the size limit.
async fn read_file(mut field: Field<'_>) -> Result<(Vec<u8>, String, Option<String>), ApiError> {
    let file_name = field.file_name().map(str::to_owned);
    let mut bytes = Vec::new();
    let mut hasher = Sha256::new();
    while let Some(chunk) = field.chunk().await? {
        if chunk.len() > MAX_FILE_BYTES - bytes.len() {
            return Err(ApiError::FileTooLarge);
        }
        hasher.update(&chunk);
        bytes.extend_from_slice(&chunk);
    }
    Ok((bytes, format!("{:x}", hasher.finalize()), file_name))
}

/// The user's asset with this id.
async fn find(state: &AppState, user_id: &str, id: &str) -> Result<Option<Asset>, ApiError> {
    sqlx::query_as!(
        Asset,
        r#"SELECT id, kind AS "kind: AssetKind", name, mime, byte_size, width, height,
                  source_asset_id, created_at
           FROM assets WHERE id = $1 AND user_id = $2"#,
        id,
        user_id,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(ApiError::internal)
}

/// The user's uploaded photo with these bytes.
async fn find_upload(
    state: &AppState,
    user_id: &str,
    sha256: &str,
) -> Result<Option<Asset>, ApiError> {
    sqlx::query_as!(
        Asset,
        r#"SELECT id, kind AS "kind: AssetKind", name, mime, byte_size, width, height,
                  source_asset_id, created_at
           FROM assets WHERE user_id = $1 AND sha256 = $2 AND kind = 'upload'"#,
        user_id,
        sha256,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(ApiError::internal)
}

async fn show(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
) -> Result<Json<Asset>, ApiError> {
    find(&state, &user.id, &id)
        .await?
        .map(Json)
        .ok_or(ApiError::NotFound)
}

async fn rename(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
    ApiJson(body): ApiJson<Rename>,
) -> Result<Json<Asset>, ApiError> {
    let name = name::check(&body.name).map_err(|message| invalid("name", message))?;
    let name_key = name::name_key(name);
    sqlx::query_as!(
        Asset,
        r#"UPDATE assets SET name = $1, name_key = $2 WHERE id = $3 AND user_id = $4
           RETURNING id AS "id!", kind AS "kind!: AssetKind", name AS "name!", mime AS "mime!",
                     byte_size AS "byte_size!", width AS "width!", height AS "height!",
                     source_asset_id, created_at AS "created_at!""#,
        name,
        name_key,
        id,
        user.id,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(ApiError::internal)?
    .map(Json)
    .ok_or(ApiError::NotFound)
}

/// Refused while a design uses the asset: the foreign key of `design_assets` blocks the statement.
async fn remove(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    // The write lock is held, so no design can change between the refusal and the count.
    let mut tx = state
        .db
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(ApiError::internal)?;
    let deleted = sqlx::query!(
        "DELETE FROM assets WHERE id = $1 AND user_id = $2",
        id,
        user.id,
    )
    .execute(&mut *tx)
    .await;

    match deleted {
        Ok(done) if done.rows_affected() == 0 => Err(ApiError::NotFound),
        Ok(_) => {
            tx.commit().await.map_err(ApiError::internal)?;
            storage::delete(&state.config.data_dir, &user.id, &id).await;
            Ok(StatusCode::NO_CONTENT)
        }
        Err(error)
            if error
                .as_database_error()
                .is_some_and(|error| error.is_foreign_key_violation()) =>
        {
            let designs =
                sqlx::query_scalar!("SELECT COUNT(*) FROM design_assets WHERE asset_id = $1", id,)
                    .fetch_one(&mut *tx)
                    .await
                    .map_err(ApiError::internal)?;
            Err(ApiError::AssetInUse { designs })
        }
        Err(error) => Err(ApiError::internal(error)),
    }
}

async fn file(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let asset = sqlx::query!(
        "SELECT mime, sha256 FROM assets WHERE id = $1 AND user_id = $2",
        id,
        user.id,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(ApiError::internal)?
    .ok_or(ApiError::NotFound)?;
    let path = storage::file_path(&state.config.data_dir, &user.id, &id);
    let etag = format!("\"{}\"", asset.sha256);
    serve(path, asset.mime, etag, &headers).await
}

async fn thumbnail(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let sha256 = sqlx::query_scalar!(
        "SELECT sha256 FROM assets WHERE id = $1 AND user_id = $2",
        id,
        user.id,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(ApiError::internal)?
    .ok_or(ApiError::NotFound)?;
    let path = storage::thumbnail_path(&state.config.data_dir, &user.id, &id);
    let etag = format!("\"{sha256}-thumb\"");
    serve(path, "image/webp".to_owned(), etag, &headers).await
}

/// Streams a stored file. It never changes, so the browser may keep it, but only for this user.
pub(crate) async fn serve(
    path: PathBuf,
    mime: String,
    etag: String,
    request: &HeaderMap,
) -> Result<Response, ApiError> {
    let cached = [
        (
            header::CACHE_CONTROL,
            "private, max-age=31536000, immutable".to_owned(),
        ),
        (header::ETAG, etag.clone()),
    ];
    let known = request
        .get(header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|tags| tags.split(',').any(|tag| tag.trim() == etag));
    if known {
        return Ok((StatusCode::NOT_MODIFIED, cached).into_response());
    }

    let file = tokio::fs::File::open(path)
        .await
        .map_err(ApiError::internal)?;
    let length = file.metadata().await.map_err(ApiError::internal)?.len();
    let content = [
        (header::CONTENT_TYPE, mime),
        (header::CONTENT_LENGTH, length.to_string()),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_owned()),
    ];
    Ok((cached, content, Body::from_stream(ReaderStream::new(file))).into_response())
}

fn invalid(field: &str, message: &str) -> ApiError {
    ApiError::ValidationFailed([(field.to_owned(), message.to_owned())].into())
}
