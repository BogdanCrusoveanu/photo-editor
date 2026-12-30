//! Stored photos and PNGs, see `api.md § Assets` and `database.md § Files`.

pub(crate) mod decode;
mod list;
mod name;
mod routes;
pub(crate) mod storage;

use sqlx::SqlitePool;

use crate::error::ApiError;

pub use list::AssetPage;
pub use name::name_key;
pub(crate) use name::{MAX_NAME_CHARS, check as check_name};
pub(crate) use routes::serve;
pub use routes::{Asset, AssetKind, routes};

/// Bytes taken by the user's photos and fonts, which count against the quota.
pub async fn storage_used(db: &SqlitePool, user_id: &str) -> Result<i64, ApiError> {
    sqlx::query_scalar!(
        r#"SELECT (SELECT COALESCE(SUM(byte_size), 0) FROM assets WHERE user_id = $1)
                + (SELECT COALESCE(SUM(byte_size), 0) FROM fonts WHERE user_id = $1)
           AS "used!: i64""#,
        user_id,
    )
    .fetch_one(db)
    .await
    .map_err(ApiError::internal)
}
