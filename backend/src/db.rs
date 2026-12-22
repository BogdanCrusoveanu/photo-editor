//! The SQLite database, and the only sources of times and ids for its rows.

use std::path::Path;
use std::time::Duration;

use sqlx::SqlitePool;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use time::OffsetDateTime;
use tower_sessions_sqlx_store::SqliteStore;
use uuid::Uuid;

#[derive(Debug, thiserror::Error)]
pub enum DbError {
    #[error("cannot create the data folder: {0}")]
    DataDir(#[from] std::io::Error),
    #[error("cannot open the database: {0}")]
    Open(#[from] sqlx::Error),
    #[error("cannot upgrade the database: {0}")]
    Migrate(#[from] sqlx::migrate::MigrateError),
}

/// Opens `app.db` in `data_dir`, creating both if needed, and applies the new migrations.
pub async fn connect(data_dir: &Path) -> Result<SqlitePool, DbError> {
    tokio::fs::create_dir_all(data_dir).await?;

    let options = SqliteConnectOptions::new()
        .filename(data_dir.join("app.db"))
        .create_if_missing(true)
        .foreign_keys(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .busy_timeout(Duration::from_secs(5));
    let pool = SqlitePoolOptions::new()
        .max_connections(8)
        .connect_with(options)
        .await?;

    sqlx::migrate!().run(&pool).await?;
    // The store owns the layout of its table, so it is not one of our migrations.
    SqliteStore::new(pool.clone()).migrate().await?;
    Ok(pool)
}

/// The current time in Unix milliseconds (UTC).
pub fn now_ms() -> i64 {
    // An `i64` of milliseconds reaches far past the last year `time` can express.
    (OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000) as i64
}

/// A new UUID v7. Ids made later sort after ids made earlier.
pub fn new_id() -> String {
    Uuid::now_v7().to_string()
}
