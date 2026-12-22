use std::io::ErrorKind;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::rejection::BytesRejection;
use axum::extract::{DefaultBodyLimit, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde::{Deserialize, Serialize, Serializer};
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx::{Sqlite, SqliteConnection, Transaction};
use ts_rs::TS;

use crate::assets::{MAX_NAME_CHARS, check_name, storage};
use crate::auth::AuthUser;
use crate::db;
use crate::designs::{doc, thumbnail};
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::page::Page;
use crate::state::AppState;

/// The document, and the other fields around it.
const MAX_BODY_BYTES: usize = 2 * 1024 * 1024 + 64 * 1024;
const MAX_THUMBNAIL_BYTES: usize = 1024 * 1024;
const COPY_ENDING: &str = " copy";

/// A part of a document as it comes from the database: JSON text, sent as the JSON itself.
#[derive(Debug, sqlx::Type)]
#[sqlx(transparent)]
pub struct ShapeJson(String);

impl Serialize for ShapeJson {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serde_json::from_str::<Value>(&self.0)
            .map_err(serde::ser::Error::custom)?
            .serialize(serializer)
    }
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DesignSummary {
    pub id: String,
    pub name: String,
    pub width: i64,
    pub height: i64,
    /// The `shape` of the document, to draw the design without loading it.
    #[ts(type = "unknown")]
    pub shape: ShapeJson,
    /// Raised by 1 each time the document is saved.
    pub revision: i64,
    pub has_thumbnail: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Serialize, TS)]
#[ts(export)]
pub struct Design {
    #[serde(flatten)]
    #[ts(flatten)]
    pub summary: DesignSummary,
    /// The frontend checks it with `parseDoc`.
    #[ts(type = "unknown")]
    pub doc: Value,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DesignPage {
    pub items: Vec<DesignSummary>,
    /// Sent back as `cursor` to get the next page. `null` on the last one.
    pub next_cursor: Option<String>,
}

#[derive(Deserialize)]
struct Paging {
    cursor: Option<String>,
    limit: Option<u32>,
}

#[derive(Deserialize)]
struct Create {
    name: String,
    doc: Value,
}

#[derive(Deserialize)]
struct Save {
    revision: i64,
    doc: Value,
}

#[derive(Deserialize)]
struct Rename {
    name: String,
}

/// The routes under `/api/designs`.
pub fn routes() -> Router<AppState> {
    let documents = Router::new()
        .route("/", get(list).post(create))
        .route("/{id}", get(show).put(save).patch(rename).delete(remove))
        .route("/{id}/duplicate", post(duplicate))
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES));
    documents.route(
        "/{id}/thumbnail",
        put(save_thumbnail)
            .layer(DefaultBodyLimit::max(MAX_THUMBNAIL_BYTES))
            .get(show_thumbnail),
    )
}

async fn list(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiQuery(paging): ApiQuery<Paging>,
) -> Result<Json<DesignPage>, ApiError> {
    let page = Page::new(paging.cursor.as_deref(), paging.limit)?;
    let fetch_limit = page.fetch_limit();
    let mut items = sqlx::query_as!(
        DesignSummary,
        r#"SELECT id, name, width, height, coalesce(doc -> '$.shape', 'null') AS "shape!: ShapeJson",
                  revision, has_thumbnail AS "has_thumbnail: bool", created_at, updated_at
           FROM designs
           WHERE user_id = $1 AND (updated_at, id) < ($2, $3)
           ORDER BY updated_at DESC, id DESC
           LIMIT $4"#,
        user.id,
        page.after_time,
        page.after_id,
        fetch_limit,
    )
    .fetch_all(&state.db)
    .await
    .map_err(ApiError::internal)?;

    let next_cursor = page.cut(&mut items, |design| (design.updated_at, &design.id));
    Ok(Json(DesignPage { items, next_cursor }))
}

async fn create(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiJson(body): ApiJson<Create>,
) -> Result<(StatusCode, Json<Design>), ApiError> {
    let name = valid_name(&body.name)?;
    let checked = doc::check(&body.doc)?;
    let id = db::new_id();
    let now = db::now_ms();

    let mut tx = begin(&state).await?;
    sqlx::query!(
        "INSERT INTO designs (id, user_id, name, width, height, doc, schema_version,
                              created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)",
        id,
        user.id,
        name,
        checked.width,
        checked.height,
        checked.json,
        checked.version,
        now,
    )
    .execute(&mut *tx)
    .await
    .map_err(ApiError::internal)?;
    use_assets(&mut tx, &user.id, &id, &checked.asset_ids).await?;
    commit(tx).await?;

    let summary = DesignSummary {
        id,
        name: name.to_owned(),
        width: checked.width,
        height: checked.height,
        shape: ShapeJson(body.doc["shape"].to_string()),
        revision: 1,
        has_thumbnail: false,
        created_at: now,
        updated_at: now,
    };
    let doc = body.doc;
    Ok((StatusCode::CREATED, Json(Design { summary, doc })))
}

async fn show(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
) -> Result<Json<Design>, ApiError> {
    let mut connection = state.db.acquire().await.map_err(ApiError::internal)?;
    find(&mut connection, &user.id, &id).await.map(Json)
}

/// Saves the document over the revision it was made from, so that two tabs cannot silently
/// overwrite each other.
async fn save(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
    ApiJson(body): ApiJson<Save>,
) -> Result<Json<DesignSummary>, ApiError> {
    let checked = doc::check(&body.doc)?;
    let now = db::now_ms();

    let mut tx = begin(&state).await?;
    let changed = sqlx::query!(
        "UPDATE designs
         SET doc = $1, width = $2, height = $3, schema_version = $4, updated_at = $5,
             revision = revision + 1
         WHERE id = $6 AND user_id = $7 AND revision = $8",
        checked.json,
        checked.width,
        checked.height,
        checked.version,
        now,
        id,
        user.id,
        body.revision,
    )
    .execute(&mut *tx)
    .await
    .map_err(ApiError::internal)?
    .rows_affected();
    if changed == 0 {
        // Fails with `NotFound` if there is no such design of this user.
        find_summary(&mut tx, &user.id, &id).await?;
        return Err(ApiError::RevisionConflict);
    }
    use_assets(&mut tx, &user.id, &id, &checked.asset_ids).await?;
    let summary = find_summary(&mut tx, &user.id, &id).await?;
    commit(tx).await?;
    Ok(Json(summary))
}

async fn rename(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
    ApiJson(body): ApiJson<Rename>,
) -> Result<Json<DesignSummary>, ApiError> {
    let name = valid_name(&body.name)?;
    let now = db::now_ms();
    sqlx::query_as!(
        DesignSummary,
        r#"UPDATE designs SET name = $1, updated_at = $2 WHERE id = $3 AND user_id = $4
           RETURNING id AS "id!", name AS "name!", width AS "width!", height AS "height!",
                     coalesce(doc -> '$.shape', 'null') AS "shape!: ShapeJson",
                     revision AS "revision!", has_thumbnail AS "has_thumbnail!: bool",
                     created_at AS "created_at!", updated_at AS "updated_at!""#,
        name,
        now,
        id,
        user.id,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(ApiError::internal)?
    .map(Json)
    .ok_or(ApiError::NotFound)
}

async fn duplicate(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
) -> Result<(StatusCode, Json<Design>), ApiError> {
    let mut connection = state.db.acquire().await.map_err(ApiError::internal)?;
    let original = find_summary(&mut connection, &user.id, &id).await?;
    drop(connection);

    // The file first, then the row.
    let copy = db::new_id();
    let data_dir = &state.config.data_dir;
    let copy_path = thumbnail::path(data_dir, &user.id, &copy);
    let mut has_thumbnail = false;
    if original.has_thumbnail {
        match tokio::fs::read(thumbnail::path(data_dir, &user.id, &id)).await {
            Ok(bytes) => {
                storage::write_file(&copy_path, &bytes)
                    .await
                    .map_err(ApiError::internal)?;
                has_thumbnail = true;
            }
            // Deleted since it was looked up: the insert finds that out.
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(ApiError::internal(error)),
        }
    }

    let inserted = insert_copy(&state, &user.id, &id, &copy, has_thumbnail).await;
    if inserted.is_err() {
        storage::remove_file(&copy_path).await;
    }
    Ok((StatusCode::CREATED, Json(inserted?)))
}

async fn insert_copy(
    state: &AppState,
    user_id: &str,
    original: &str,
    copy: &str,
    has_thumbnail: bool,
) -> Result<Design, ApiError> {
    let mut tx = begin(state).await?;
    // Read again inside the transaction: it may have been renamed or deleted.
    let name = copy_name(&find_summary(&mut tx, user_id, original).await?.name);
    let now = db::now_ms();
    sqlx::query!(
        "INSERT INTO designs (id, user_id, name, width, height, doc, schema_version,
                              has_thumbnail, created_at, updated_at)
         SELECT $1, user_id, $2, width, height, doc, schema_version, $3, $4, $4
         FROM designs WHERE id = $5",
        copy,
        name,
        has_thumbnail,
        now,
        original,
    )
    .execute(&mut *tx)
    .await
    .map_err(ApiError::internal)?;
    sqlx::query!(
        "INSERT INTO design_assets (design_id, asset_id)
         SELECT $1, asset_id FROM design_assets WHERE design_id = $2",
        copy,
        original,
    )
    .execute(&mut *tx)
    .await
    .map_err(ApiError::internal)?;
    let design = find(&mut tx, user_id, copy).await?;
    commit(tx).await?;
    Ok(design)
}

async fn remove(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    // The rows of `design_assets` go with it.
    let deleted = sqlx::query!(
        "DELETE FROM designs WHERE id = $1 AND user_id = $2",
        id,
        user.id,
    )
    .execute(&state.db)
    .await
    .map_err(ApiError::internal)?
    .rows_affected();
    if deleted == 0 {
        return Err(ApiError::NotFound);
    }
    storage::remove_file(&thumbnail::path(&state.config.data_dir, &user.id, &id)).await;
    Ok(StatusCode::NO_CONTENT)
}

async fn save_thumbnail(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
    body: Result<Bytes, BytesRejection>,
) -> Result<StatusCode, ApiError> {
    let body = body?;
    let mut connection = state.db.acquire().await.map_err(ApiError::internal)?;
    find_summary(&mut connection, &user.id, &id).await?;
    drop(connection);

    // The permit goes into the task, which runs on even if the client goes away.
    let permit = Arc::clone(&state.decoding)
        .acquire_owned()
        .await
        .map_err(ApiError::internal)?;
    let png = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        thumbnail::make(&body)
    })
    .await
    .map_err(ApiError::internal)??;

    let path = thumbnail::path(&state.config.data_dir, &user.id, &id);
    storage::write_file(&path, &png)
        .await
        .map_err(ApiError::internal)?;
    // `updated_at` stays: the design itself has not changed.
    let marked = sqlx::query!(
        "UPDATE designs SET has_thumbnail = 1 WHERE id = $1 AND user_id = $2",
        id,
        user.id,
    )
    .execute(&state.db)
    .await;
    match marked {
        Ok(done) if done.rows_affected() == 1 => Ok(StatusCode::NO_CONTENT),
        // Deleted while the thumbnail was made.
        Ok(_) => {
            storage::remove_file(&path).await;
            Err(ApiError::NotFound)
        }
        Err(error) => Err(ApiError::internal(error)),
    }
}

async fn show_thumbnail(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiPath(id): ApiPath<String>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let mut connection = state.db.acquire().await.map_err(ApiError::internal)?;
    let design = find_summary(&mut connection, &user.id, &id).await?;
    drop(connection);
    if !design.has_thumbnail {
        return Err(ApiError::NotFound);
    }
    let path = thumbnail::path(&state.config.data_dir, &user.id, &id);
    let png = tokio::fs::read(path)
        .await
        .map_err(|error| match error.kind() {
            // The design was deleted since it was looked up.
            ErrorKind::NotFound => ApiError::NotFound,
            _ => ApiError::internal(error),
        })?;

    // It is replaced under the same address, so the browser has to ask each time.
    let etag = format!("\"{:x}\"", Sha256::digest(&png));
    let cached = [
        (header::CACHE_CONTROL, "private, no-cache".to_owned()),
        (header::ETAG, etag.clone()),
    ];
    let known = headers
        .get(header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|tags| tags.split(',').any(|tag| tag.trim() == etag));
    if known {
        return Ok((StatusCode::NOT_MODIFIED, cached).into_response());
    }
    let content = [
        (header::CONTENT_TYPE, "image/png"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ];
    Ok((cached, content, png).into_response())
}

/// A transaction that holds the write lock from the start, so that what it reads stays true and it
/// waits for other writers instead of failing.
async fn begin(state: &AppState) -> Result<Transaction<'static, Sqlite>, ApiError> {
    state
        .db
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(ApiError::internal)
}

async fn commit(tx: Transaction<'static, Sqlite>) -> Result<(), ApiError> {
    tx.commit().await.map_err(ApiError::internal)
}

/// Makes `design_assets` of a design match its document, whose photos must all be the user's.
async fn use_assets(
    db: &mut SqliteConnection,
    user_id: &str,
    design_id: &str,
    asset_ids: &str,
) -> Result<(), ApiError> {
    let missing = sqlx::query_scalar!(
        r#"SELECT CAST(value AS TEXT) AS "id!: String" FROM json_each($1)
           WHERE value NOT IN (SELECT id FROM assets WHERE user_id = $2)
           LIMIT 1"#,
        asset_ids,
        user_id,
    )
    .fetch_optional(&mut *db)
    .await
    .map_err(ApiError::internal)?;
    if let Some(id) = missing {
        return Err(doc::invalid(format!("There is no photo with the id {id}.")));
    }

    sqlx::query!("DELETE FROM design_assets WHERE design_id = $1", design_id)
        .execute(&mut *db)
        .await
        .map_err(ApiError::internal)?;
    sqlx::query!(
        "INSERT INTO design_assets (design_id, asset_id) SELECT $1, value FROM json_each($2)",
        design_id,
        asset_ids,
    )
    .execute(&mut *db)
    .await
    .map_err(ApiError::internal)?;
    Ok(())
}

/// The user's design with this id, without its document.
async fn find_summary(
    db: &mut SqliteConnection,
    user_id: &str,
    id: &str,
) -> Result<DesignSummary, ApiError> {
    sqlx::query_as!(
        DesignSummary,
        r#"SELECT id, name, width, height, coalesce(doc -> '$.shape', 'null') AS "shape!: ShapeJson",
                  revision, has_thumbnail AS "has_thumbnail: bool", created_at, updated_at
           FROM designs WHERE id = $1 AND user_id = $2"#,
        id,
        user_id,
    )
    .fetch_optional(db)
    .await
    .map_err(ApiError::internal)?
    .ok_or(ApiError::NotFound)
}

/// The user's design with this id. One query, so that the document is of the revision given.
async fn find(db: &mut SqliteConnection, user_id: &str, id: &str) -> Result<Design, ApiError> {
    let row = sqlx::query!(
        r#"SELECT id, name, width, height, coalesce(doc -> '$.shape', 'null') AS "shape!: ShapeJson",
                  revision, has_thumbnail AS "has_thumbnail: bool", created_at, updated_at, doc
           FROM designs WHERE id = $1 AND user_id = $2"#,
        id,
        user_id,
    )
    .fetch_optional(db)
    .await
    .map_err(ApiError::internal)?
    .ok_or(ApiError::NotFound)?;
    let summary = DesignSummary {
        id: row.id,
        name: row.name,
        width: row.width,
        height: row.height,
        shape: row.shape,
        revision: row.revision,
        has_thumbnail: row.has_thumbnail,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
    let doc = serde_json::from_str(&row.doc).map_err(ApiError::internal)?;
    Ok(Design { summary, doc })
}

fn valid_name(name: &str) -> Result<&str, ApiError> {
    check_name(name).map_err(|message| {
        ApiError::ValidationFailed([("name".to_owned(), message.to_owned())].into())
    })
}

/// "Poster" becomes "Poster copy". A long name is cut so that the ending still fits.
fn copy_name(name: &str) -> String {
    let kept: String = name
        .chars()
        .take(MAX_NAME_CHARS - COPY_ENDING.len())
        .collect();
    format!("{}{COPY_ENDING}", kept.trim_end())
}
