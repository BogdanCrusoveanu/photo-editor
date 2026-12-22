mod common;

use common::TestApp;
use photo_editor::db;
use sqlx::SqlitePool;
use uuid::Uuid;

async fn insert_user(pool: &SqlitePool, email: &str) -> String {
    let (id, now) = (db::new_id(), db::now_ms());
    sqlx::query!(
        "INSERT INTO users (id, email, display_name, password_hash, created_at, updated_at)
         VALUES ($1, $2, 'Name', 'hash', $3, $3)",
        id,
        email,
        now,
    )
    .execute(pool)
    .await
    .unwrap();
    id
}

async fn insert_asset(pool: &SqlitePool, user_id: &str) -> String {
    let (id, now) = (db::new_id(), db::now_ms());
    sqlx::query!(
        "INSERT INTO assets (id, user_id, kind, name, name_key, mime, byte_size, width, height,
                             sha256, created_at)
         VALUES ($1, $2, 'upload', 'Photo', 'photo', 'image/png', 1, 1, 1, $1, $3)",
        id,
        user_id,
        now,
    )
    .execute(pool)
    .await
    .unwrap();
    id
}

async fn insert_design(pool: &SqlitePool, user_id: &str) -> Result<String, sqlx::Error> {
    let (id, now) = (db::new_id(), db::now_ms());
    sqlx::query!(
        "INSERT INTO designs (id, user_id, name, width, height, doc, schema_version, created_at,
                              updated_at)
         VALUES ($1, $2, 'Design', 1, 1, '{}', 1, $3, $3)",
        id,
        user_id,
        now,
    )
    .execute(pool)
    .await?;
    Ok(id)
}

/// A user with one photo and one design that uses it.
async fn insert_user_with_design(pool: &SqlitePool, email: &str) -> String {
    let user_id = insert_user(pool, email).await;
    let asset_id = insert_asset(pool, &user_id).await;
    let design_id = insert_design(pool, &user_id).await.unwrap();
    sqlx::query!(
        "INSERT INTO design_assets (design_id, asset_id) VALUES ($1, $2)",
        design_id,
        asset_id,
    )
    .execute(pool)
    .await
    .unwrap();
    user_id
}

/// The number of users, assets, designs and `design_assets` rows.
async fn row_counts(pool: &SqlitePool) -> (i64, i64, i64, i64) {
    sqlx::query_as(
        "SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM assets),
                (SELECT count(*) FROM designs), (SELECT count(*) FROM design_assets)",
    )
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn pragma(pool: &SqlitePool, statement: &'static str) -> i64 {
    sqlx::query_scalar(statement).fetch_one(pool).await.unwrap()
}

#[tokio::test]
async fn connections_have_the_listed_settings() {
    let app = TestApp::new().await;
    let journal_mode: String = sqlx::query_scalar("PRAGMA journal_mode")
        .fetch_one(&app.db)
        .await
        .unwrap();

    assert_eq!(journal_mode, "wal");
    assert_eq!(pragma(&app.db, "PRAGMA foreign_keys").await, 1);
    // 1 is NORMAL.
    assert_eq!(pragma(&app.db, "PRAGMA synchronous").await, 1);
    assert_eq!(pragma(&app.db, "PRAGMA busy_timeout").await, 5000);
    assert_eq!(app.db.options().get_max_connections(), 8);
}

#[tokio::test]
async fn foreign_keys_are_enforced() {
    let app = TestApp::new().await;
    let error = insert_design(&app.db, "no such user").await.unwrap_err();
    assert!(
        error
            .as_database_error()
            .is_some_and(|error| error.is_foreign_key_violation()),
        "{error}"
    );
}

#[tokio::test]
async fn deleting_a_user_removes_their_rows_in_one_statement() {
    let app = TestApp::new().await;
    let user_id = insert_user_with_design(&app.db, "gone@example.com").await;
    insert_user_with_design(&app.db, "stays@example.com").await;

    sqlx::query!("DELETE FROM users WHERE id = $1", user_id)
        .execute(&app.db)
        .await
        .unwrap();

    assert_eq!(row_counts(&app.db).await, (1, 1, 1, 1));
}

#[tokio::test]
async fn a_second_start_changes_nothing() {
    async fn snapshot(pool: &SqlitePool) -> Vec<String> {
        sqlx::query_scalar(
            "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL
             UNION ALL
             SELECT version || ' ' || installed_on || ' ' || hex(checksum) FROM _sqlx_migrations",
        )
        .fetch_all(pool)
        .await
        .unwrap()
    }

    let app = TestApp::new().await;
    insert_user_with_design(&app.db, "kept@example.com").await;
    let before = snapshot(&app.db).await;
    app.db.close().await;

    let pool = db::connect(&app.data_dir).await.unwrap();
    assert_eq!(snapshot(&pool).await, before);
    assert_eq!(row_counts(&pool).await, (1, 1, 1, 1));
    pool.close().await;
}

#[test]
fn ids_are_uuid_v7_and_sort_by_age() {
    let (first, second) = (db::new_id(), db::new_id());
    assert_eq!(Uuid::parse_str(&first).unwrap().get_version_num(), 7);
    assert!(first < second);
}
