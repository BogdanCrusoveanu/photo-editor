use std::sync::Arc;

use sqlx::SqlitePool;

use crate::config::Config;

/// Shared by all request handlers. Cloning copies pointers only.
#[derive(Debug, Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: SqlitePool,
}

impl AppState {
    pub fn new(config: Config, db: SqlitePool) -> Self {
        Self {
            config: Arc::new(config),
            db,
        }
    }
}
