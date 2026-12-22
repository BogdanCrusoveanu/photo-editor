//! Accounts and sessions, see `api.md § Auth` and `§ Account`.

mod account;
mod password;
mod routes;
mod session;

use std::time::Duration;

use sqlx::SqlitePool;
use tower_sessions::ExpiredDeletion;
use tower_sessions_sqlx_store::SqliteStore;

pub use account::{reset_password, routes as account_routes};
pub use routes::{Me, User, routes};
pub use session::{AuthUser, session_layer};

/// Deletes expired sessions now and then every hour. Ends only with the runtime.
pub async fn delete_expired_sessions(db: SqlitePool) {
    let store = SqliteStore::new(db);
    let mut hourly = tokio::time::interval(Duration::from_secs(60 * 60));
    loop {
        hourly.tick().await;
        // The pool is closed when the server stops.
        if let Err(error) = store.delete_expired().await {
            tracing::warn!(%error, "cannot delete expired sessions");
        }
    }
}
