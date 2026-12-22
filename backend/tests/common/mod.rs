// Every test file compiles its own copy of this module and uses only a part of it.
#![allow(dead_code)]

use std::fs;
use std::net::SocketAddr;
use std::path::PathBuf;

use axum_test::TestServer;
use photo_editor::config::Config;
use photo_editor::state::AppState;
use photo_editor::{build_app, db};
use sqlx::SqlitePool;
use tempfile::TempDir;

pub const INDEX_HTML: &str = "<!doctype html><title>app shell</title><p>Photo editor app shell</p>";

/// The app on a real port, over its own empty data folder and database.
/// The static folder holds only `200.html`. The server keeps cookies between requests.
pub struct TestApp {
    pub server: TestServer,
    pub db: SqlitePool,
    pub data_dir: PathBuf,
    _dir: TempDir,
}

impl TestApp {
    pub async fn new() -> Self {
        Self::with(|_| {}).await
    }

    /// Like `new`, with settings changed by `change`.
    pub async fn with(change: impl FnOnce(&mut Config)) -> Self {
        // Windows cannot delete a database that is still open, and closing the pool cannot be
        // left to `drop`. The folders are under `target/`, so `cargo clean` removes leftovers.
        let dir = tempfile::tempdir_in(env!("CARGO_TARGET_TMPDIR")).unwrap();
        fs::write(dir.path().join("200.html"), INDEX_HTML).unwrap();

        let mut config = Config::from_lookup(|_| Ok(None)).unwrap();
        config.data_dir = dir.path().join("data");
        config.static_dir = dir.path().to_path_buf();
        // The test server speaks plain HTTP.
        config.cookie_secure = false;
        change(&mut config);

        let data_dir = config.data_dir.clone();
        let db = db::connect(&data_dir).await.unwrap();
        let app = build_app(AppState::new(config, db.clone()));
        // Rate limits need the client address, which only a real connection has.
        let server = TestServer::builder()
            .http_transport()
            .save_cookies()
            .build(app.into_make_service_with_connect_info::<SocketAddr>());

        Self {
            server,
            db,
            data_dir,
            _dir: dir,
        }
    }
}
