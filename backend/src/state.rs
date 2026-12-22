use std::sync::Arc;

use crate::config::Config;

/// Shared by all request handlers. Cloning copies pointers only.
#[derive(Debug, Clone)]
pub struct AppState {
    pub config: Arc<Config>,
}

impl AppState {
    pub fn new(config: Config) -> Self {
        Self {
            config: Arc::new(config),
        }
    }
}
