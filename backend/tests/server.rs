mod common;

use axum::http::{Method, StatusCode, header};
use axum::routing::{get, post};
use axum::{Json, Router};
use axum_test::TestServer;
use common::TestApp;
use photo_editor::error::{ApiJson, ApiPath};
use serde_json::{Value, json};

#[tokio::test]
async fn health() {
    let app = TestApp::new().await;
    let response = app.server.get("/api/health").await;
    response.assert_status_ok();
    response.assert_json(&json!({ "status": "ok", "cutoutAvailable": false }));
}

#[tokio::test]
async fn unknown_api_paths_give_a_json_404() {
    let app = TestApp::new().await;
    let expected = json!({ "error": { "code": "NOT_FOUND", "message": "Not found." } });
    for path in ["/api", "/api/", "/api/nope", "/api/nope/deeper"] {
        let response = app.server.get(path).expect_failure().await;
        response.assert_status(StatusCode::NOT_FOUND);
        response.assert_json(&expected);
    }
    let response = app
        .server
        .method(Method::DELETE, "/api/health")
        .expect_failure()
        .await;
    response.assert_json(&expected);
}

#[tokio::test]
async fn unknown_pages_get_the_app_shell() {
    let app = TestApp::new().await;
    for path in ["/", "/design/123", "/apiary"] {
        let response = app.server.get(path).await;
        response.assert_status(StatusCode::OK);
        response.assert_text(common::INDEX_HTML);
    }
}

#[tokio::test]
async fn cross_site_posts_are_refused() {
    let app = TestApp::new().await;
    let response = app
        .server
        .post("/api/health")
        .add_header("sec-fetch-site", "cross-site")
        .add_header(header::ORIGIN, "https://elsewhere.example")
        .expect_failure()
        .await;
    response.assert_status(StatusCode::FORBIDDEN);
    assert_eq!(
        response.json::<Value>()["error"]["code"],
        "CROSS_SITE_REQUEST"
    );
}

#[tokio::test]
async fn text_is_compressed() {
    let app = TestApp::new().await;
    let response = app
        .server
        .get("/")
        .add_header(header::ACCEPT_ENCODING, "gzip")
        .await;
    assert_eq!(response.header(header::CONTENT_ENCODING), "gzip");
}

// No real route takes a body yet, so these use one made for the test.
fn echo_server() -> TestServer {
    async fn echo(ApiJson(value): ApiJson<Value>) -> Json<Value> {
        Json(value)
    }
    TestServer::new(Router::new().route("/echo", post(echo)))
}

#[tokio::test]
async fn a_body_that_is_not_json_is_a_bad_request() {
    for content_type in ["application/json", "text/plain"] {
        let response = echo_server()
            .post("/echo")
            .bytes("not json".into())
            .content_type(content_type)
            .expect_failure()
            .await;
        response.assert_status(StatusCode::BAD_REQUEST);
        assert_eq!(response.json::<Value>()["error"]["code"], "BAD_REQUEST");
    }
}

#[tokio::test]
async fn a_body_that_is_too_large_uses_the_same_format() {
    let response = echo_server()
        .post("/echo")
        .json(&"x".repeat(3 * 1024 * 1024))
        .expect_failure()
        .await;
    response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(response.json::<Value>()["error"]["code"], "FILE_TOO_LARGE");
}

#[tokio::test]
async fn a_bad_path_parameter_is_a_bad_request() {
    async fn item(ApiPath(id): ApiPath<u32>) -> String {
        id.to_string()
    }
    let server = TestServer::new(Router::new().route("/items/{id}", get(item)));
    let response = server.get("/items/abc").expect_failure().await;
    response.assert_status(StatusCode::BAD_REQUEST);
    assert_eq!(response.json::<Value>()["error"]["code"], "BAD_REQUEST");
}
