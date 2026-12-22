mod common;

use axum::http::{StatusCode, header};
use axum_test::TestResponse;
use common::TestApp;
use serde_json::{Value, json};

const EMAIL: &str = "ana@example.com";
const PASSWORD: &str = "long enough password";

fn registration(email: &str) -> Value {
    json!({ "email": email, "password": PASSWORD, "displayName": "Ana" })
}

fn credentials(email: &str, password: &str) -> Value {
    json!({ "email": email, "password": password })
}

async fn register(app: &TestApp, body: &Value) -> TestResponse {
    app.server.post("/api/auth/register").json(body).await
}

async fn login(app: &TestApp, email: &str, password: &str) -> TestResponse {
    app.server
        .post("/api/auth/login")
        .json(&credentials(email, password))
        .await
}

async fn me(app: &TestApp) -> TestResponse {
    app.server.get("/api/auth/me").await
}

fn session_id(response: &TestResponse) -> String {
    response.cookie("pe_session").value().to_owned()
}

fn code(response: &TestResponse) -> Value {
    response.json::<Value>()["error"]["code"].clone()
}

#[tokio::test]
async fn register_me_logout() {
    let app = TestApp::new().await;
    me(&app).await.assert_status(StatusCode::UNAUTHORIZED);

    let registered = register(&app, &registration(EMAIL)).await;
    registered.assert_status(StatusCode::CREATED);
    let user = registered.json::<Value>();
    assert_eq!(user["email"], EMAIL);
    assert_eq!(user["displayName"], "Ana");
    assert!(user["id"].is_string() && user["createdAt"].is_i64());
    assert_eq!(user.as_object().unwrap().len(), 4);

    let current = me(&app).await;
    current.assert_status_ok();
    let mut expected = user.clone();
    expected["storageUsed"] = json!(0);
    expected["storageQuota"] = json!(2048_u64 * 1024 * 1024);
    current.assert_json(&expected);

    let logout = app.server.post("/api/auth/logout").await;
    logout.assert_status(StatusCode::NO_CONTENT);
    let response = me(&app).await;
    response.assert_status(StatusCode::UNAUTHORIZED);
    assert_eq!(code(&response), "UNAUTHENTICATED");

    // Logout ended the session on the server, not only in the browser.
    app.server
        .get("/api/auth/me")
        .add_cookie(registered.cookie("pe_session"))
        .expect_failure()
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn the_email_ignores_capitals_and_outer_spaces() {
    let app = TestApp::new().await;
    let response = register(&app, &registration("  Ana@Example.COM ")).await;
    assert_eq!(response.json::<Value>()["email"], EMAIL);

    login(&app, "ANA@EXAMPLE.COM", PASSWORD)
        .await
        .assert_status_ok();

    let again = register(&app, &registration("ana@EXAMPLE.com")).await;
    again.assert_status(StatusCode::CONFLICT);
    assert_eq!(code(&again), "EMAIL_TAKEN");
}

#[tokio::test]
async fn invalid_fields_are_named() {
    let app = TestApp::new().await;
    let body = json!({ "email": "ana", "password": "too short", "displayName": "   " });
    let response = register(&app, &body).await;
    response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let fields = response.json::<Value>()["error"]["fields"].clone();
    for name in ["email", "password", "displayName"] {
        assert!(fields[name].is_string(), "{name}: {fields}");
    }
}

#[tokio::test]
async fn a_wrong_password_and_an_unknown_email_look_the_same() {
    let app = TestApp::new().await;
    register(&app, &registration(EMAIL)).await;

    let wrong = login(&app, EMAIL, "not the password").await;
    let unknown = login(&app, "nobody@example.com", PASSWORD).await;

    wrong.assert_status(StatusCode::UNAUTHORIZED);
    unknown.assert_status(StatusCode::UNAUTHORIZED);
    assert_eq!(code(&wrong), "INVALID_CREDENTIALS");
    assert_eq!(wrong.text(), unknown.text());
}

#[tokio::test]
async fn login_and_register_change_the_session_id() {
    let app = TestApp::new().await;
    let registered = register(&app, &registration(EMAIL)).await;
    let first = login(&app, EMAIL, PASSWORD).await;
    let second = login(&app, EMAIL, PASSWORD).await;
    assert_ne!(session_id(&registered), session_id(&first));
    assert_ne!(session_id(&first), session_id(&second));

    // The id from before the login no longer works.
    app.server
        .get("/api/auth/me")
        .clear_cookies()
        .add_cookie(first.cookie("pe_session"))
        .expect_failure()
        .await
        .assert_status(StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn raising_the_session_epoch_signs_out() {
    let app = TestApp::new().await;
    register(&app, &registration(EMAIL)).await;

    sqlx::query("UPDATE users SET session_epoch = session_epoch + 1")
        .execute(&app.db)
        .await
        .unwrap();

    me(&app).await.assert_status(StatusCode::UNAUTHORIZED);
    login(&app, EMAIL, PASSWORD).await.assert_status_ok();
    me(&app).await.assert_status_ok();
}

#[tokio::test]
async fn the_database_holds_only_a_hash() {
    let app = TestApp::new().await;
    register(&app, &registration(EMAIL)).await;

    let stored: String = sqlx::query_scalar("SELECT password_hash FROM users")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert!(stored.starts_with("$argon2id$"), "{stored}");
    assert!(!stored.contains(PASSWORD));
}

#[tokio::test]
async fn the_cookie_is_protected_and_lasts_30_days() {
    let app = TestApp::with(|config| config.cookie_secure = true).await;
    let response = register(&app, &registration(EMAIL)).await;

    let cookie = response.header(header::SET_COOKIE);
    let cookie = cookie.to_str().unwrap();
    for part in [
        "pe_session=",
        "HttpOnly",
        "SameSite=Lax",
        "Secure",
        "Path=/",
        "Max-Age=2592000",
    ] {
        assert!(cookie.contains(part), "no {part} in {cookie}");
    }
}

#[tokio::test]
async fn closed_registration_is_refused() {
    let app = TestApp::with(|config| config.registration_open = false).await;
    let response = register(&app, &registration(EMAIL)).await;
    response.assert_status(StatusCode::FORBIDDEN);
    assert_eq!(code(&response), "REGISTRATION_CLOSED");
}

#[tokio::test]
async fn the_11th_quick_login_is_refused() {
    let app = TestApp::new().await;
    for _ in 0..10 {
        login(&app, EMAIL, PASSWORD)
            .await
            .assert_status(StatusCode::UNAUTHORIZED);
    }

    let response = login(&app, EMAIL, PASSWORD).await;
    response.assert_status(StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(code(&response), "RATE_LIMITED");
    let wait: u64 = response
        .header(header::RETRY_AFTER)
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    assert!((1..=6).contains(&wait), "{wait}");

    // Register shares the limit; the other routes have none.
    register(&app, &registration(EMAIL))
        .await
        .assert_status(StatusCode::TOO_MANY_REQUESTS);
    me(&app).await.assert_status(StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn proxy_headers_count_only_when_trusted() {
    for trust_proxy in [false, true] {
        let app = TestApp::with(|config| config.trust_proxy = trust_proxy).await;
        let mut last = StatusCode::OK;
        for number in 0..11 {
            last = app
                .server
                .post("/api/auth/login")
                .add_header("x-forwarded-for", format!("203.0.113.{number}"))
                .json(&credentials(EMAIL, PASSWORD))
                .expect_failure()
                .await
                .status_code();
        }
        let expected = if trust_proxy {
            StatusCode::UNAUTHORIZED
        } else {
            StatusCode::TOO_MANY_REQUESTS
        };
        assert_eq!(last, expected, "trust_proxy = {trust_proxy}");
    }
}
