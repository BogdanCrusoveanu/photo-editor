//! A signed-in user's own account, see `api.md § Account`, and the operator's password reset.

use std::io::ErrorKind;
use std::path::Path;

use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{patch, post};
use axum::{Json, Router};
use serde::Deserialize;
use sqlx::SqlitePool;
use tower_sessions::Session;
use uuid::Uuid;

use crate::auth::routes::{check_display_name, check_password, normalized};
use crate::auth::session::{AuthUser, sign_in};
use crate::auth::{User, password};
use crate::db;
use crate::error::{ApiError, ApiJson};
use crate::state::AppState;

/// The folders under the data folder that hold one folder per user, see `database.md § Files`.
const USER_FOLDERS: [&str; 3] = ["assets", "thumbs", "fonts"];

// No `Debug` on the request bodies, so a password cannot end up in a log.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Profile {
    display_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PasswordChange {
    current_password: String,
    new_password: String,
}

#[derive(Deserialize)]
struct Deletion {
    password: String,
}

/// The routes under `/api/account`.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/", patch(update))
        .route("/password", post(change_password))
        .route("/delete", post(delete))
}

async fn update(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiJson(body): ApiJson<Profile>,
) -> Result<Json<User>, ApiError> {
    let display_name = check_display_name(&body.display_name)
        .map_err(|message| invalid("displayName", message))?;
    let now = db::now_ms();
    sqlx::query!(
        "UPDATE users SET display_name = $1, updated_at = $2 WHERE id = $3",
        display_name,
        now,
        user.id,
    )
    .execute(&state.db)
    .await
    .map_err(ApiError::internal)?;
    Ok(Json(User {
        display_name,
        ..user
    }))
}

async fn change_password(
    State(state): State<AppState>,
    session: Session,
    AuthUser(user): AuthUser,
    ApiJson(body): ApiJson<PasswordChange>,
) -> Result<StatusCode, ApiError> {
    check_password(&body.new_password).map_err(|message| invalid("newPassword", message))?;
    let old_hash = confirm(
        &state.db,
        &user.id,
        body.current_password,
        "currentPassword",
    )
    .await?;

    let hash = password::hash(body.new_password).await?;
    let now = db::now_ms();
    // Matching the old hash keeps this from undoing a reset made since it was read.
    let epoch = sqlx::query_scalar!(
        "UPDATE users
         SET password_hash = $1, session_epoch = session_epoch + 1, updated_at = $2
         WHERE id = $3 AND password_hash = $4
         RETURNING session_epoch",
        hash,
        now,
        user.id,
        old_hash,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(ApiError::internal)?
    .ok_or(ApiError::Unauthenticated)?;

    sign_in(&session, &user.id, epoch).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete(
    State(state): State<AppState>,
    session: Session,
    AuthUser(user): AuthUser,
    ApiJson(body): ApiJson<Deletion>,
) -> Result<StatusCode, ApiError> {
    confirm(&state.db, &user.id, body.password, "password").await?;

    // Every other table cascades from this row.
    sqlx::query!("DELETE FROM users WHERE id = $1", user.id)
        .execute(&state.db)
        .await
        .map_err(ApiError::internal)?;
    delete_files(&state.config.data_dir, &user.id).await;

    session.flush().await.map_err(ApiError::internal)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Checks the signed-in user's password again, and returns its hash. `field` names the input that
/// a wrong one is reported on.
async fn confirm(
    db: &SqlitePool,
    user_id: &str,
    given: String,
    field: &str,
) -> Result<String, ApiError> {
    let stored = sqlx::query_scalar!("SELECT password_hash FROM users WHERE id = $1", user_id)
        .fetch_optional(db)
        .await
        .map_err(ApiError::internal)?
        .ok_or(ApiError::Unauthenticated)?;
    if !password::verify(given, Some(stored.clone())).await? {
        return Err(invalid(field, "Wrong password."));
    }
    Ok(stored)
}

fn invalid(field: &str, message: &str) -> ApiError {
    ApiError::ValidationFailed([(field.to_owned(), message.to_owned())].into())
}

/// Removes the user's folders. A failure is only logged: the account is gone already.
async fn delete_files(data_dir: &Path, user_id: &str) {
    for folder in USER_FOLDERS {
        let path = data_dir.join(folder).join(user_id);
        if let Err(error) = tokio::fs::remove_dir_all(&path).await
            && error.kind() != ErrorKind::NotFound
        {
            tracing::warn!(%error, path = %path.display(), "cannot delete a user's files");
        }
    }
}

/// Gives the account with `email` a new random password and ends all of its sessions. Returns the
/// password, or `None` if there is no such account.
pub async fn reset_password(db: &SqlitePool, email: &str) -> Result<Option<String>, ApiError> {
    let email = normalized(email);
    // 122 random bits.
    let new_password = Uuid::new_v4().simple().to_string();
    let hash = password::hash(new_password.clone()).await?;
    let now = db::now_ms();
    let changed = sqlx::query!(
        "UPDATE users
         SET password_hash = $1, session_epoch = session_epoch + 1, updated_at = $2
         WHERE email = $3",
        hash,
        now,
        email,
    )
    .execute(db)
    .await
    .map_err(ApiError::internal)?
    .rows_affected();
    Ok((changed > 0).then_some(new_password))
}
