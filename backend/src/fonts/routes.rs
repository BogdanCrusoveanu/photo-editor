use std::path::{Path, PathBuf};

use axum::extract::multipart::{Field, MultipartRejection};
use axum::extract::{DefaultBodyLimit, Multipart, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum::routing::{delete, get};
use axum::{Json, Router};
use serde::Serialize;
use ts_rs::TS;

use super::read::{self, Info};
use crate::assets::{serve, storage};
use crate::auth::AuthUser;
use crate::db;
use crate::error::{ApiError, ApiPath};
use crate::state::AppState;

const MAX_FILE_BYTES: usize = 10 * 1024 * 1024;
/// The file, and the boundaries around it.
const MAX_BODY_BYTES: usize = 11 * 1024 * 1024;
const MAX_FILES: i64 = 100;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Font {
    pub id: String,
    pub family: String,
    /// Equal to `weight_max` for a fixed font.
    pub weight_min: i64,
    pub weight_max: i64,
    pub italic: bool,
    pub byte_size: i64,
    pub created_at: i64,
}

#[derive(Debug, Serialize, TS)]
#[ts(export)]
pub struct FontList {
    pub items: Vec<Font>,
}

/// The routes under `/api/fonts`.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/",
            get(list)
                .post(upload)
                .layer(DefaultBodyLimit::max(MAX_BODY_BYTES)),
        )
        .route("/{id}", delete(remove))
        .route("/{id}/file", get(file))
}

fn file_path(data_dir: &Path, user_id: &str, font_id: &str) -> PathBuf {
    data_dir.join("fonts").join(user_id).join(font_id)
}

async fn list(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Json<FontList>, ApiError> {
    let items = sqlx::query_as!(
        Font,
        r#"SELECT id, family, weight_min, weight_max, italic AS "italic: bool", byte_size,
                  created_at
           FROM fonts WHERE user_id = $1
           ORDER BY family, weight_min, weight_max, italic"#,
        user.id,
    )
    .fetch_all(&state.db)
    .await
    .map_err(ApiError::internal)?;
    Ok(Json(FontList { items }))
}

async fn upload(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    multipart: Result<Multipart, MultipartRejection>,
) -> Result<(StatusCode, Json<Font>), ApiError> {
    let bytes = read_body(multipart?).await?;
    let (bytes, info) = tokio::task::spawn_blocking(move || {
        let info = read::read(&bytes);
        (bytes, info)
    })
    .await
    .map_err(ApiError::internal)?;
    let info = info?;

    let font = Font {
        id: db::new_id(),
        family: info.family.clone(),
        weight_min: info.weight_min.into(),
        weight_max: info.weight_max.into(),
        italic: info.italic,
        byte_size: bytes.len() as i64,
        created_at: db::now_ms(),
    };
    let data_dir = &state.config.data_dir;
    let path = file_path(data_dir, &user.id, &font.id);
    storage::write_file(&path, &bytes)
        .await
        .map_err(ApiError::internal)?;

    match insert(&state, &user.id, &font, &info).await {
        Ok(replaced) => {
            if let Some(old) = replaced {
                storage::remove_file(&file_path(data_dir, &user.id, &old)).await;
            }
            Ok((StatusCode::CREATED, Json(font)))
        }
        Err(error) => {
            storage::remove_file(&path).await;
            Err(error)
        }
    }
}

/// Adds the row in place of the one with the same family, weight and italic, and returns the id
/// of that one. Refused when there is no room.
async fn insert(
    state: &AppState,
    user_id: &str,
    font: &Font,
    info: &Info,
) -> Result<Option<String>, ApiError> {
    // The write lock is held, so no other upload can take the room between the check and the insert.
    let mut tx = state
        .db
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(ApiError::internal)?;
    let replaced = sqlx::query_scalar!(
        r#"DELETE FROM fonts
           WHERE user_id = $1 AND family = $2 AND weight_min = $3 AND weight_max = $4
             AND italic = $5
           RETURNING id AS "id!""#,
        user_id,
        font.family,
        font.weight_min,
        font.weight_max,
        font.italic,
    )
    .fetch_optional(&mut *tx)
    .await
    .map_err(ApiError::internal)?;

    // Without the replaced file.
    let used = sqlx::query!(
        r#"SELECT (SELECT COUNT(*) FROM fonts WHERE user_id = $1) AS "files!: i64",
                  (SELECT COALESCE(SUM(byte_size), 0) FROM assets WHERE user_id = $1)
                + (SELECT COALESCE(SUM(byte_size), 0) FROM fonts WHERE user_id = $1)
                  AS "bytes!: i64""#,
        user_id,
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(ApiError::internal)?;
    if used.files >= MAX_FILES {
        return Err(ApiError::TooManyFonts);
    }
    let quota = i64::try_from(state.config.user_quota_bytes()).unwrap_or(i64::MAX);
    if used.bytes.saturating_add(font.byte_size) > quota {
        return Err(ApiError::QuotaExceeded);
    }

    sqlx::query!(
        "INSERT INTO fonts (id, user_id, family, weight_min, weight_max, italic, mime, byte_size,
                            created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        font.id,
        user_id,
        font.family,
        font.weight_min,
        font.weight_max,
        font.italic,
        info.mime,
        font.byte_size,
        font.created_at,
    )
    .execute(&mut *tx)
    .await
    .map_err(ApiError::internal)?;
    tx.commit().await.map_err(ApiError::internal)?;
    Ok(replaced)
}

/// The bytes of the `file` field.
async fn read_body(mut multipart: Multipart) -> Result<Vec<u8>, ApiError> {
    let mut file = None;
    while let Some(field) = multipart.next_field().await? {
        if field.name() == Some("file") && file.is_none() {
            file = Some(read_file(field).await?);
        }
    }
    file.ok_or_else(|| {
        ApiError::ValidationFailed([("file".to_owned(), "Choose a file.".to_owned())].into())
    })
}

/// Stops at the size limit.
async fn read_file(mut field: Field<'_>) -> Result<Vec<u8>, ApiError> {
    let mut bytes = Vec::new();
    while let Some(chunk) = field.chunk().await? {
        if chunk.len() > MAX_FILE_BYTES - bytes.len() {
            return Err(ApiError::FileTooLarge);
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn file(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let mime = sqlx::query_scalar!(
        "SELECT mime FROM fonts WHERE id = $1 AND user_id = $2",
        id,
        user.id,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(ApiError::internal)?
    .ok_or(ApiError::NotFound)?;
    let path = file_path(&state.config.data_dir, &user.id, &id);
    // Another file gets another id.
    serve(path, mime, format!("\"{id}\""), &headers).await
}

async fn remove(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    let deleted = sqlx::query!(
        "DELETE FROM fonts WHERE id = $1 AND user_id = $2",
        id,
        user.id,
    )
    .execute(&state.db)
    .await
    .map_err(ApiError::internal)?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    storage::remove_file(&file_path(&state.config.data_dir, &user.id, &id)).await;
    Ok(StatusCode::NO_CONTENT)
}
