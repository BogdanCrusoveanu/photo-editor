use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::State;
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use tower_governor::governor::GovernorConfigBuilder;
use tower_governor::key_extractor::{KeyExtractor, PeerIpKeyExtractor, SmartIpKeyExtractor};
use tower_governor::{GovernorError, GovernorLayer};
use tower_sessions::Session;
use ts_rs::TS;

use crate::auth::password;
use crate::auth::session::{AuthUser, sign_in};
use crate::config::Config;
use crate::db;
use crate::error::{ApiError, ApiJson};
use crate::state::AppState;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct User {
    pub id: String,
    pub email: String,
    pub display_name: String,
    pub created_at: i64,
}

/// The answer of `me`: the user, and how full their storage is.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Me {
    #[serde(flatten)]
    #[ts(flatten)]
    pub user: User,
    /// Bytes taken by the user's photos and fonts.
    pub storage_used: i64,
    pub storage_quota: u64,
}

// No `Debug` on the request bodies, so a password cannot end up in a log.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Register {
    email: String,
    password: String,
    display_name: String,
}

#[derive(Deserialize)]
struct Login {
    email: String,
    password: String,
}

/// The routes under `/api/auth`. Must be called inside a Tokio runtime.
pub fn routes(config: &Config) -> Router<AppState> {
    let guessable = Router::new()
        .route("/register", post(register))
        .route("/login", post(login));
    let guessable = if config.trust_proxy {
        rate_limited(guessable, SmartIpKeyExtractor)
    } else {
        rate_limited(guessable, PeerIpKeyExtractor)
    };

    guessable
        .route("/logout", post(logout))
        .route("/me", get(me))
}

/// A burst of 10 requests per client address, then one every 6 seconds.
fn rate_limited<K>(router: Router<AppState>, extractor: K) -> Router<AppState>
where
    K: KeyExtractor + Send + Sync + 'static,
    K::Key: Send + Sync + 'static,
{
    let limits = Arc::new(
        GovernorConfigBuilder::default()
            .per_second(6)
            .burst_size(10)
            .key_extractor(extractor)
            .finish()
            .expect("the period and the burst are not zero"),
    );

    // Forget addresses that have their full burst again, or the list only grows.
    let limiter = Arc::clone(limits.limiter());
    tokio::spawn(async move {
        let mut hourly = tokio::time::interval(Duration::from_secs(60 * 60));
        loop {
            hourly.tick().await;
            limiter.retain_recent();
        }
    });

    router.route_layer(GovernorLayer::new(limits).error_handler(rejected))
}

fn rejected(error: GovernorError) -> Response<Body> {
    match error {
        GovernorError::TooManyRequests { wait_time, .. } => {
            let mut response = ApiError::RateLimited.into_response();
            // `wait_time` is rounded down, and a client that comes back early is refused again.
            response
                .headers_mut()
                .insert(header::RETRY_AFTER, (wait_time + 1).into());
            response
        }
        other => ApiError::internal(other).into_response(),
    }
}

async fn register(
    State(state): State<AppState>,
    session: Session,
    ApiJson(body): ApiJson<Register>,
) -> Result<(StatusCode, Json<User>), ApiError> {
    if !state.config.registration_open {
        return Err(ApiError::RegistrationClosed);
    }

    let email = normalized(&body.email);
    let mut fields = BTreeMap::new();
    if !is_email(&email) {
        fields.insert("email".into(), "Enter a valid email address.".into());
    }
    if let Err(message) = check_password(&body.password) {
        fields.insert("password".into(), message.into());
    }
    let display_name = check_display_name(&body.display_name);
    if let Err(message) = display_name {
        fields.insert("displayName".into(), message.into());
    }
    let (true, Ok(display_name)) = (fields.is_empty(), display_name) else {
        return Err(ApiError::ValidationFailed(fields));
    };

    let hash = password::hash(body.password).await?;
    let (id, now) = (db::new_id(), db::now_ms());
    sqlx::query!(
        "INSERT INTO users (id, email, display_name, password_hash, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $5)",
        id,
        email,
        display_name,
        hash,
        now,
    )
    .execute(&state.db)
    .await
    .map_err(|error| {
        // The only unique column a new row can collide on is the email.
        if error
            .as_database_error()
            .is_some_and(|error| error.is_unique_violation())
        {
            ApiError::EmailTaken
        } else {
            ApiError::internal(error)
        }
    })?;

    sign_in(&session, &id, 0).await?;
    let user = User {
        id,
        email,
        display_name,
        created_at: now,
    };
    Ok((StatusCode::CREATED, Json(user)))
}

async fn login(
    State(state): State<AppState>,
    session: Session,
    ApiJson(body): ApiJson<Login>,
) -> Result<Json<User>, ApiError> {
    let email = normalized(&body.email);
    let row = sqlx::query!(
        "SELECT id, email, display_name, password_hash, session_epoch, created_at
         FROM users WHERE email = $1",
        email,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(ApiError::internal)?;

    let stored = row.as_ref().map(|row| row.password_hash.clone());
    let matches = password::verify(body.password, stored).await?;
    let Some(row) = row.filter(|_| matches) else {
        return Err(ApiError::InvalidCredentials);
    };

    sign_in(&session, &row.id, row.session_epoch).await?;
    Ok(Json(User {
        id: row.id,
        email: row.email,
        display_name: row.display_name,
        created_at: row.created_at,
    }))
}

async fn logout(session: Session) -> Result<StatusCode, ApiError> {
    session.flush().await.map_err(ApiError::internal)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn me(State(state): State<AppState>, AuthUser(user): AuthUser) -> Result<Json<Me>, ApiError> {
    let storage_used = sqlx::query_scalar!(
        r#"SELECT (SELECT COALESCE(SUM(byte_size), 0) FROM assets WHERE user_id = $1)
                + (SELECT COALESCE(SUM(byte_size), 0) FROM fonts WHERE user_id = $1)
           AS "used!: i64""#,
        user.id,
    )
    .fetch_one(&state.db)
    .await
    .map_err(ApiError::internal)?;
    Ok(Json(Me {
        user,
        storage_used,
        storage_quota: state.config.user_quota_bytes(),
    }))
}

/// The name as it is stored, or what is wrong with it.
pub(super) fn check_display_name(name: &str) -> Result<String, &'static str> {
    let name = name.trim();
    if (1..=120).contains(&name.chars().count()) {
        Ok(name.to_owned())
    } else {
        Err("Use 1 to 120 characters.")
    }
}

pub(super) fn check_password(password: &str) -> Result<(), &'static str> {
    if (10..=128).contains(&password.chars().count()) {
        Ok(())
    } else {
        Err("Use 10 to 128 characters.")
    }
}

pub(super) fn normalized(email: &str) -> String {
    email.trim().to_lowercase()
}

/// One `@` with text on both sides. 254 is the longest address that mail can be sent to.
fn is_email(email: &str) -> bool {
    email.len() <= 254
        && email.split_once('@').is_some_and(|(name, domain)| {
            !name.is_empty() && !domain.is_empty() && !domain.contains('@')
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emails() {
        for good in ["a@b", "first.last+tag@example.com"] {
            assert!(is_email(good), "{good}");
        }
        let long = format!("{}@example.com", "a".repeat(250));
        for bad in ["", "a", "@b", "a@", "a@b@c", &long] {
            assert!(!is_email(bad), "{bad}");
        }
    }
}
