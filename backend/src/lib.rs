pub mod assets;
pub mod auth;
pub mod config;
pub mod cutout;
pub mod db;
pub mod designs;
pub mod error;
pub mod fonts;
mod page;
pub mod state;

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, Version, header};
use axum::response::IntoResponse;
use axum::routing::{any, get};
use axum::{Json, Router};
use serde::Serialize;
use tower_http::compression::CompressionLayer;
use tower_http::compression::predicate::{Predicate, SizeAbove};
use tower_http::csrf::{CsrfLayer, ProtectionError};
use tower_http::services::{ServeDir, ServeFile};
use tower_http::trace::TraceLayer;
use ts_rs::TS;

use crate::error::ApiError;
use crate::state::AppState;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Health {
    #[ts(type = "\"ok\"")]
    pub status: &'static str,
    pub cutout_available: bool,
}

pub fn build_app(state: AppState) -> Router {
    let api = Router::new()
        .route("/health", get(health))
        .nest("/cutout", cutout::routes())
        .nest("/auth", auth::routes(&state.config))
        .nest("/account", auth::account_routes())
        .nest("/assets", assets::routes())
        .nest("/designs", designs::routes())
        .nest("/fonts", fonts::routes())
        .fallback(not_found)
        .method_not_allowed_fallback(not_found)
        .layer(auth::session_layer(&state.config, state.db.clone()));

    let static_dir = &state.config.static_dir;
    // `fallback`, not `not_found_service`: the app shell must answer 200.
    let frontend = ServeDir::new(static_dir).fallback(ServeFile::new(static_dir.join("200.html")));

    let csrf = CsrfLayer::new()
        .with_rejection_response(|_: ProtectionError| ApiError::CrossSiteRequest.into_response());
    let compression = CompressionLayer::new().compress_when(SizeAbove::default().and(is_text));

    Router::new()
        .nest("/api", api)
        // `nest` does not cover the path with a trailing slash.
        .route("/api/", any(not_found))
        .fallback_service(frontend)
        .layer(csrf)
        .layer(compression)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

async fn health(State(state): State<AppState>) -> Json<Health> {
    Json(Health {
        status: "ok",
        cutout_available: state.cutout.available(),
    })
}

async fn not_found() -> ApiError {
    ApiError::NotFound
}

/// Photos and fonts are compressed already, so only text is worth gzip.
fn is_text(_: StatusCode, _: Version, headers: &HeaderMap, _: &axum::http::Extensions) -> bool {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    let mime = content_type.split(';').next().unwrap_or_default().trim();
    mime.starts_with("text/")
        || matches!(
            mime,
            "application/json"
                | "application/javascript"
                | "application/manifest+json"
                | "application/xml"
                | "image/svg+xml"
        )
}
