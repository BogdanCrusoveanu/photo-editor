use axum::Router;
use axum::body::Bytes;
use axum::extract::rejection::BytesRejection;
use axum::extract::{DefaultBodyLimit, State};
use axum::http::header;
use axum::response::IntoResponse;
use axum::routing::post;

use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::state::AppState;

const MAX_BODY_BYTES: usize = 5 * 1024 * 1024;

/// The routes under `/api/cutout`.
pub fn routes() -> Router<AppState> {
    Router::new().route(
        "/mask",
        post(mask).layer(DefaultBodyLimit::max(MAX_BODY_BYTES)),
    )
}

async fn mask(
    State(state): State<AppState>,
    AuthUser(_): AuthUser,
    body: Result<Bytes, BytesRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let png = state.cutout.mask(body?, state.decoding).await?;
    let headers = [
        (header::CONTENT_TYPE, "image/png"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ];
    Ok((headers, png))
}
