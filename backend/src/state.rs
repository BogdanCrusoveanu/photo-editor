use std::sync::Arc;

use sqlx::SqlitePool;
use tokio::sync::Semaphore;

use crate::config::Config;

/// Shared by all request handlers. Cloning copies pointers only.
#[derive(Debug, Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: SqlitePool,
    /// One permit per image that may be decoded at the same time, because each can take
    /// hundreds of megabytes.
    pub decoding: Arc<Semaphore>,
}

impl AppState {
    pub fn new(config: Config, db: SqlitePool) -> Self {
        Self {
            config: Arc::new(config),
            db,
            decoding: Arc::new(Semaphore::new(2)),
        }
    }
}
