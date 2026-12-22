mod common;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use axum::http::StatusCode;
use axum_test::TestResponse;
use common::TestApp;
use photo_editor::db;
use serde_json::{Value, json};
use sqlx::SqlitePool;

const EMAIL: &str = "ana@example.com";
const PASSWORD: &str = "long enough password";
const NEW_PASSWORD: &str = "another long password";

/// Registers and stays signed in. Returns the user's id.
async fn register(app: &TestApp, email: &str) -> String {
    let body = json!({ "email": email, "password": PASSWORD, "displayName": "Ana" });
    let response = app
        .server
        .post("/api/auth/register")
        .clear_cookies()
        .json(&body)
        .await;
    response.assert_status(StatusCode::CREATED);
    response.json::<Value>()["id"].as_str().unwrap().to_owned()
}

/// Signs in as a new browser would.
async fn login(app: &TestApp, email: &str, password: &str) -> TestResponse {
    app.server
        .post("/api/auth/login")
        .clear_cookies()
        .json(&json!({ "email": email, "password": password }))
        .await
}

/// `me` with the cookie that `response` set.
async fn me_as(app: &TestApp, response: &TestResponse) -> StatusCode {
    app.server
        .get("/api/auth/me")
        .clear_cookies()
        .add_cookie(response.cookie("pe_session"))
        .await
        .status_code()
}

async fn change_password(app: &TestApp, current: &str, new: &str) -> TestResponse {
    app.server
        .post("/api/account/password")
        .json(&json!({ "currentPassword": current, "newPassword": new }))
        .await
}

fn field(response: &TestResponse, name: &str) -> Value {
    response.json::<Value>()["error"]["fields"][name].clone()
}

#[tokio::test]
async fn the_name_can_be_changed() {
    let app = TestApp::new().await;
    register(&app, EMAIL).await;

    let response = app
        .server
        .patch("/api/account")
        .json(&json!({ "displayName": "  Ana Maria " }))
        .await;
    response.assert_status_ok();
    assert_eq!(response.json::<Value>()["displayName"], "Ana Maria");
    let me = app.server.get("/api/auth/me").await.json::<Value>();
    assert_eq!(me["displayName"], "Ana Maria");

    let empty = app
        .server
        .patch("/api/account")
        .json(&json!({ "displayName": " " }))
        .await;
    empty.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(field(&empty, "displayName").is_string());
}

#[tokio::test]
async fn a_new_password_ends_the_other_sessions_only() {
    let mut app = TestApp::new().await;
    register(&app, EMAIL).await;
    let other = login(&app, EMAIL, PASSWORD).await;
    let current = login(&app, EMAIL, PASSWORD).await;
    assert_eq!(me_as(&app, &other).await, StatusCode::OK);

    // `me_as` leaves the cookie it sent in the jar, so sign the current session in again.
    app.server.clear_cookies();
    app.server.add_cookie(current.cookie("pe_session"));
    let changed = change_password(&app, PASSWORD, NEW_PASSWORD).await;
    changed.assert_status(StatusCode::NO_CONTENT);

    app.server.get("/api/auth/me").await.assert_status_ok();
    assert_eq!(me_as(&app, &other).await, StatusCode::UNAUTHORIZED);
    // The current session moved to a new id.
    assert_eq!(me_as(&app, &current).await, StatusCode::UNAUTHORIZED);

    login(&app, EMAIL, PASSWORD)
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
    login(&app, EMAIL, NEW_PASSWORD).await.assert_status_ok();
}

#[tokio::test]
async fn a_password_change_needs_the_current_one() {
    let app = TestApp::new().await;
    register(&app, EMAIL).await;

    let wrong = change_password(&app, "not the password", NEW_PASSWORD).await;
    wrong.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(field(&wrong, "currentPassword").is_string());

    let short = change_password(&app, PASSWORD, "short").await;
    short.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(field(&short, "newPassword").is_string());

    login(&app, EMAIL, PASSWORD).await.assert_status_ok();
}

#[tokio::test]
async fn the_account_routes_need_a_session() {
    let app = TestApp::new().await;
    let calls = [
        app.server
            .patch("/api/account")
            .json(&json!({ "displayName": "Ana" })),
        app.server
            .post("/api/account/password")
            .json(&json!({ "currentPassword": PASSWORD, "newPassword": NEW_PASSWORD })),
        app.server
            .post("/api/account/delete")
            .json(&json!({ "password": PASSWORD })),
    ];
    for call in calls {
        call.await.assert_status(StatusCode::UNAUTHORIZED);
    }
}

/// One row in every table that belongs to a user, and one file in every folder of theirs.
async fn add_work(app: &TestApp, user_id: &str) -> Vec<PathBuf> {
    let (asset, design, font) = (db::new_id(), db::new_id(), db::new_id());
    sqlx::query!(
        "INSERT INTO assets (id, user_id, kind, name, name_key, mime, byte_size, width, height,
                             sha256, created_at)
         VALUES ($1, $2, 'upload', 'Photo', 'photo', 'image/png', 1000, 1, 1, $1, 0)",
        asset,
        user_id,
    )
    .execute(&app.db)
    .await
    .unwrap();
    sqlx::query!(
        "INSERT INTO designs (id, user_id, name, width, height, doc, schema_version, created_at,
                              updated_at)
         VALUES ($1, $2, 'Design', 1, 1, '{}', 1, 0, 0)",
        design,
        user_id,
    )
    .execute(&app.db)
    .await
    .unwrap();
    sqlx::query!(
        "INSERT INTO design_assets (design_id, asset_id) VALUES ($1, $2)",
        design,
        asset,
    )
    .execute(&app.db)
    .await
    .unwrap();
    sqlx::query!(
        "INSERT INTO fonts (id, user_id, family, weight_min, weight_max, italic, mime, byte_size,
                            created_at)
         VALUES ($1, $2, 'Family', 400, 400, 0, 'font/ttf', 200, 0)",
        font,
        user_id,
    )
    .execute(&app.db)
    .await
    .unwrap();

    let files = [
        ("assets", asset.clone()),
        ("assets", format!("{asset}.thumb")),
        ("thumbs", design),
        ("fonts", font),
    ];
    files
        .map(|(folder, name)| {
            let dir = app.data_dir.join(folder).join(user_id);
            fs::create_dir_all(&dir).unwrap();
            let path = dir.join(name);
            fs::write(&path, "bytes").unwrap();
            path
        })
        .into()
}

/// How many users, assets, designs, uses of assets and fonts there are.
async fn rows(db: &SqlitePool) -> [i64; 5] {
    let row = sqlx::query!(
        r#"SELECT (SELECT COUNT(*) FROM users) AS "users!: i64",
                  (SELECT COUNT(*) FROM assets) AS "assets!: i64",
                  (SELECT COUNT(*) FROM designs) AS "designs!: i64",
                  (SELECT COUNT(*) FROM design_assets) AS "uses!: i64",
                  (SELECT COUNT(*) FROM fonts) AS "fonts!: i64""#
    )
    .fetch_one(db)
    .await
    .unwrap();
    [row.users, row.assets, row.designs, row.uses, row.fonts]
}

#[tokio::test]
async fn deleting_an_account_removes_its_rows_and_files_only() {
    let app = TestApp::new().await;
    let bob = register(&app, "bob@example.com").await;
    let bobs_files = add_work(&app, &bob).await;
    let bobs_session = login(&app, "bob@example.com", PASSWORD).await;
    let ana = register(&app, EMAIL).await;
    let anas_files = add_work(&app, &ana).await;

    let anas_session = login(&app, EMAIL, PASSWORD).await;

    let me = app.server.get("/api/auth/me").await.json::<Value>();
    assert_eq!(me["storageUsed"], 1200);

    let wrong = app
        .server
        .post("/api/account/delete")
        .json(&json!({ "password": "not the password" }))
        .await;
    wrong.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert!(field(&wrong, "password").is_string());
    assert_eq!(rows(&app.db).await, [2; 5]);

    let deleted = app
        .server
        .post("/api/account/delete")
        .json(&json!({ "password": PASSWORD }))
        .await;
    deleted.assert_status(StatusCode::NO_CONTENT);
    assert_eq!(me_as(&app, &anas_session).await, StatusCode::UNAUTHORIZED);

    assert_eq!(rows(&app.db).await, [1; 5]);
    for path in anas_files {
        assert!(!path.exists(), "{}", path.display());
    }
    for folder in ["assets", "thumbs", "fonts"] {
        assert!(!app.data_dir.join(folder).join(&ana).exists(), "{folder}");
    }
    for path in bobs_files {
        assert!(path.exists(), "{}", path.display());
    }
    assert_eq!(me_as(&app, &bobs_session).await, StatusCode::OK);
    login(&app, EMAIL, PASSWORD)
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
}

/// Runs the built program the way an operator does.
fn command(data_dir: &Path, args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_photo-editor"))
        .args(args)
        .env("APP_DATA_DIR", data_dir)
        .output()
        .unwrap()
}

fn printed_password(output: &Output) -> String {
    assert!(output.status.success(), "{output:?}");
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .find_map(|line| line.strip_prefix("New password: "))
        .unwrap()
        .to_owned()
}

#[tokio::test]
async fn reset_password_works_beside_a_running_server() {
    let app = TestApp::new().await;
    register(&app, EMAIL).await;
    let session = login(&app, EMAIL, PASSWORD).await;

    let password = printed_password(&command(
        &app.data_dir,
        &["reset-password", " ANA@example.com "],
    ));

    assert_eq!(me_as(&app, &session).await, StatusCode::UNAUTHORIZED);
    login(&app, EMAIL, PASSWORD)
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
    login(&app, EMAIL, &password).await.assert_status_ok();
}

#[tokio::test]
async fn reset_password_works_without_a_server() {
    let dir = tempfile::tempdir_in(env!("CARGO_TARGET_TMPDIR")).unwrap();
    let pool = db::connect(dir.path()).await.unwrap();
    sqlx::query!(
        "INSERT INTO users (id, email, display_name, password_hash, created_at, updated_at)
         VALUES ('1', $1, 'Ana', 'old hash', 0, 0)",
        EMAIL,
    )
    .execute(&pool)
    .await
    .unwrap();
    pool.close().await;

    printed_password(&command(dir.path(), &["reset-password", EMAIL]));

    let pool = db::connect(dir.path()).await.unwrap();
    let user = sqlx::query!("SELECT password_hash, session_epoch FROM users")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(user.password_hash.starts_with("$argon2id$"));
    assert_eq!(user.session_epoch, 1);
    pool.close().await;
}

#[tokio::test]
async fn reset_password_reports_what_is_wrong() {
    let app = TestApp::new().await;

    let unknown = command(&app.data_dir, &["reset-password", "nobody@example.com"]);
    assert!(!unknown.status.success(), "{unknown:?}");
    assert!(String::from_utf8_lossy(&unknown.stdout).contains("no account"));

    let usage = command(&app.data_dir, &["reset-password"]);
    assert_eq!(usage.status.code(), Some(2), "{usage:?}");

    let elsewhere = app.data_dir.join("wrong");
    let missing = command(&elsewhere, &["reset-password", EMAIL]);
    assert!(!missing.status.success(), "{missing:?}");
    assert!(!elsewhere.exists());
}
