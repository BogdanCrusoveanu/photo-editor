//! The session cookie, and the extractor that handlers use to require a signed-in user.

use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use sqlx::SqlitePool;
use time::{Duration, OffsetDateTime};
use tower_sessions::cookie::SameSite;
use tower_sessions::{Expiry, Session, SessionManagerLayer};
use tower_sessions_sqlx_store::SqliteStore;

use crate::auth::User;
use crate::config::Config;
use crate::error::ApiError;
use crate::state::AppState;

const USER_ID: &str = "user_id";
const EPOCH: &str = "session_epoch";
/// The day of the last use. A session is saved, and its 30 days start again, only when it changes.
const SEEN: &str = "seen_day";

pub fn session_layer(config: &Config, db: SqlitePool) -> SessionManagerLayer<SqliteStore> {
    SessionManagerLayer::new(SqliteStore::new(db))
        .with_name("pe_session")
        .with_http_only(true)
        .with_same_site(SameSite::Lax)
        .with_secure(config.cookie_secure)
        .with_expiry(Expiry::OnInactivity(Duration::days(30)))
}

/// Signs `user_id` in under a new session id, so an id planted before the login is worthless.
pub(super) async fn sign_in(session: &Session, user_id: &str, epoch: i64) -> Result<(), ApiError> {
    session.cycle_id().await.map_err(ApiError::internal)?;
    session
        .insert(USER_ID, user_id)
        .await
        .map_err(ApiError::internal)?;
    session
        .insert(EPOCH, epoch)
        .await
        .map_err(ApiError::internal)?;
    session
        .insert(SEEN, today())
        .await
        .map_err(ApiError::internal)
}

fn today() -> i64 {
    OffsetDateTime::now_utc().unix_timestamp() / Duration::DAY.whole_seconds()
}

/// The signed-in user. Rejects with 401 if there is none.
#[derive(Debug)]
pub struct AuthUser(pub User);

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let session = Session::from_request_parts(parts, state)
            .await
            .map_err(|(_, cause)| ApiError::internal(cause))?;
        let user_id: Option<String> = session.get(USER_ID).await.map_err(ApiError::internal)?;
        let epoch: Option<i64> = session.get(EPOCH).await.map_err(ApiError::internal)?;
        let (Some(user_id), Some(epoch)) = (user_id, epoch) else {
            return Err(ApiError::Unauthenticated);
        };

        let user = sqlx::query_as!(
            User,
            "SELECT id, email, display_name, created_at FROM users
             WHERE id = $1 AND session_epoch = $2",
            user_id,
            epoch,
        )
        .fetch_optional(&state.db)
        .await
        .map_err(ApiError::internal)?
        .ok_or(ApiError::Unauthenticated)?;

        let today = today();
        if session.get(SEEN).await.map_err(ApiError::internal)? != Some(today) {
            session
                .insert(SEEN, today)
                .await
                .map_err(ApiError::internal)?;
        }
        Ok(Self(user))
    }
}
