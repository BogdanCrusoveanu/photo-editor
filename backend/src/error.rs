//! The one error format of the API, see `api.md § Errors`, and extractors that use it.

use std::collections::BTreeMap;
use std::error::Error;

use axum::Json;
use axum::extract::multipart::{MultipartError, MultipartRejection};
use axum::extract::rejection::{BytesRejection, JsonRejection, PathRejection, QueryRejection};
use axum::extract::{FromRequest, FromRequestParts};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export)]
pub enum ErrorCode {
    BadRequest,
    Unauthenticated,
    InvalidCredentials,
    RegistrationClosed,
    CrossSiteRequest,
    NotFound,
    EmailTaken,
    RevisionConflict,
    AssetInUse,
    FileTooLarge,
    ImageTooLarge,
    QuotaExceeded,
    UnsupportedImage,
    UnsupportedFont,
    ValidationFailed,
    RateLimited,
    CutoutBusy,
    Internal,
    CutoutUnavailable,
}

#[derive(Debug, Serialize, TS)]
#[ts(export)]
pub struct ErrorBody {
    pub error: ErrorDetail,
}

#[derive(Debug, Serialize, TS)]
#[ts(export)]
pub struct ErrorDetail {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub fields: Option<BTreeMap<String, String>>,
}

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("{0}")]
    BadRequest(String),
    #[error("Please sign in.")]
    Unauthenticated,
    #[error("Wrong email or password.")]
    InvalidCredentials,
    #[error("New accounts cannot be created on this server.")]
    RegistrationClosed,
    #[error("Requests from other sites are not allowed.")]
    CrossSiteRequest,
    #[error("Not found.")]
    NotFound,
    #[error("This email address already has an account.")]
    EmailTaken,
    #[error("This design was changed somewhere else.")]
    RevisionConflict,
    #[error("This photo is used in {designs} design{}.", if *designs == 1 { "" } else { "s" })]
    AssetInUse { designs: i64 },
    #[error("The file is too large.")]
    FileTooLarge,
    #[error("The image has too many pixels.")]
    ImageTooLarge,
    #[error("Your storage is full.")]
    QuotaExceeded,
    #[error("This image type is not supported.")]
    UnsupportedImage,
    #[error("{0}")]
    UnsupportedFont(&'static str),
    #[error("You have too many font files. Delete one of your fonts first.")]
    TooManyFonts,
    #[error("Some fields are not valid.")]
    ValidationFailed(BTreeMap<String, String>),
    #[error("Too many attempts. Wait a moment and try again.")]
    RateLimited,
    #[error("Background removal is busy. Try again in a moment.")]
    CutoutBusy,
    /// The cause goes to the log, never to the client.
    #[error("Something went wrong on the server.")]
    Internal(#[source] Box<dyn Error + Send + Sync>),
    #[error("Background removal is not available on this server.")]
    CutoutUnavailable,
}

impl ApiError {
    pub fn internal(cause: impl Into<Box<dyn Error + Send + Sync>>) -> Self {
        Self::Internal(cause.into())
    }

    pub fn code(&self) -> ErrorCode {
        match self {
            Self::BadRequest(_) => ErrorCode::BadRequest,
            Self::Unauthenticated => ErrorCode::Unauthenticated,
            Self::InvalidCredentials => ErrorCode::InvalidCredentials,
            Self::RegistrationClosed => ErrorCode::RegistrationClosed,
            Self::CrossSiteRequest => ErrorCode::CrossSiteRequest,
            Self::NotFound => ErrorCode::NotFound,
            Self::EmailTaken => ErrorCode::EmailTaken,
            Self::RevisionConflict => ErrorCode::RevisionConflict,
            Self::AssetInUse { .. } => ErrorCode::AssetInUse,
            Self::FileTooLarge => ErrorCode::FileTooLarge,
            Self::ImageTooLarge => ErrorCode::ImageTooLarge,
            Self::QuotaExceeded => ErrorCode::QuotaExceeded,
            Self::UnsupportedImage => ErrorCode::UnsupportedImage,
            Self::UnsupportedFont(_) => ErrorCode::UnsupportedFont,
            Self::TooManyFonts => ErrorCode::QuotaExceeded,
            Self::ValidationFailed(_) => ErrorCode::ValidationFailed,
            Self::RateLimited => ErrorCode::RateLimited,
            Self::CutoutBusy => ErrorCode::CutoutBusy,
            Self::Internal(_) => ErrorCode::Internal,
            Self::CutoutUnavailable => ErrorCode::CutoutUnavailable,
        }
    }

    pub fn status(&self) -> StatusCode {
        match self {
            Self::BadRequest(_) => StatusCode::BAD_REQUEST,
            Self::Unauthenticated | Self::InvalidCredentials => StatusCode::UNAUTHORIZED,
            Self::RegistrationClosed | Self::CrossSiteRequest => StatusCode::FORBIDDEN,
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::EmailTaken | Self::RevisionConflict | Self::AssetInUse { .. } => {
                StatusCode::CONFLICT
            }
            Self::FileTooLarge | Self::ImageTooLarge | Self::QuotaExceeded | Self::TooManyFonts => {
                StatusCode::PAYLOAD_TOO_LARGE
            }
            Self::UnsupportedImage | Self::UnsupportedFont(_) => StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Self::ValidationFailed(_) => StatusCode::UNPROCESSABLE_ENTITY,
            Self::RateLimited | Self::CutoutBusy => StatusCode::TOO_MANY_REQUESTS,
            Self::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
            Self::CutoutUnavailable => StatusCode::SERVICE_UNAVAILABLE,
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        if let Self::Internal(cause) = &self {
            tracing::error!(%cause, "internal error");
        }
        let status = self.status();
        let code = self.code();
        let message = self.to_string();
        let fields = match self {
            Self::ValidationFailed(fields) => Some(fields),
            _ => None,
        };
        let body = ErrorBody {
            error: ErrorDetail {
                code,
                message,
                fields,
            },
        };
        (status, Json(body)).into_response()
    }
}

/// A rejected request is the client's fault: too large, or otherwise bad.
fn rejected(status: StatusCode, text: String) -> ApiError {
    if status == StatusCode::PAYLOAD_TOO_LARGE {
        ApiError::FileTooLarge
    } else if status.is_server_error() {
        ApiError::internal(text)
    } else {
        ApiError::BadRequest(text)
    }
}

macro_rules! from_rejection {
    ($($rejection:ty),*) => {$(
        impl From<$rejection> for ApiError {
            fn from(rejection: $rejection) -> Self {
                rejected(rejection.status(), rejection.body_text())
            }
        }
    )*};
}

from_rejection!(
    BytesRejection,
    JsonRejection,
    MultipartError,
    MultipartRejection,
    PathRejection,
    QueryRejection
);

// Handlers use these in place of axum's extractors, so rejections get the API's error format.

#[derive(Debug, FromRequest)]
#[from_request(via(axum::Json), rejection(ApiError))]
pub struct ApiJson<T>(pub T);

#[derive(Debug, FromRequestParts)]
#[from_request(via(axum::extract::Path), rejection(ApiError))]
pub struct ApiPath<T>(pub T);

#[derive(Debug, FromRequestParts)]
#[from_request(via(axum::extract::Query), rejection(ApiError))]
pub struct ApiQuery<T>(pub T);

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn internal_errors_do_not_leak_the_cause() {
        let response = ApiError::internal("password of the database").into_response();
        assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);

        let body = axum::body::to_bytes(response.into_body(), 1024)
            .await
            .unwrap();
        assert_eq!(
            body,
            r#"{"error":{"code":"INTERNAL","message":"Something went wrong on the server."}}"#
        );
    }
}
