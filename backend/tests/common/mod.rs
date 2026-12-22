use std::fs;

use axum_test::TestServer;
use photo_editor::build_app;
use photo_editor::config::Config;
use photo_editor::state::AppState;
use tempfile::TempDir;

pub const INDEX_HTML: &str = "<!doctype html><title>app shell</title><p>Photo editor app shell</p>";

/// A server over an empty data folder and a static folder that holds only `200.html`.
/// Keep the `TempDir` alive as long as the server is used.
pub fn server() -> (TestServer, TempDir) {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("200.html"), INDEX_HTML).unwrap();

    let mut config = Config::from_lookup(|_| Ok(None)).unwrap();
    config.data_dir = dir.path().join("data");
    config.static_dir = dir.path().to_path_buf();

    (TestServer::new(build_app(AppState::new(config))), dir)
}
