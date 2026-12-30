use std::sync::Arc;

use sqlx::SqlitePool;
use tokio::sync::Semaphore;

use crate::config::Config;
use crate::cutout::Cutout;

/// Shared by all request handlers. Cloning copies pointers only.
#[derive(Debug, Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: SqlitePool,
    /// One permit per image that may be decoded at the same time, because each can take
    /// hundreds of megabytes.
    pub decoding: Arc<Semaphore>,
    pub cutout: Arc<Cutout>,
}

impl AppState {
    pub fn new(config: Config, db: SqlitePool) -> Self {
        let cutout = Cutout::new(&config.data_dir, config.cutout_threads);
        Self {
            cutout: Arc::new(cutout),
            config: Arc::new(config),
            db,
            decoding: Arc::new(Semaphore::new(2)),
        }
    }
}
