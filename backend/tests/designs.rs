mod common;

use std::fs;
use std::io::Cursor;

use axum::body::Bytes;
use axum::http::{StatusCode, header};
use axum_test::TestResponse;
use axum_test::multipart::{MultipartForm, Part};
use common::TestApp;
use image::{ImageFormat, Rgba, RgbaImage};
use serde_json::{Value, json};

/// Registers and stays signed in. Returns the user's id.
async fn register(app: &TestApp, email: &str) -> String {
    let body = json!({ "email": email, "password": "long enough password", "displayName": "Ana" });
    let response = app
        .server
        .post("/api/auth/register")
        .clear_cookies()
        .json(&body)
        .await;
    response.assert_status(StatusCode::CREATED);
    response.json::<Value>()["id"].as_str().unwrap().to_owned()
}

async fn signed_in() -> (TestApp, String) {
    let app = TestApp::new().await;
    let user = register(&app, "ana@example.com").await;
    (app, user)
}

fn png(width: u32, height: u32) -> Vec<u8> {
    let image = RgbaImage::from_pixel(width, height, Rgba([255, 0, 0, 128]));
    let mut bytes = Cursor::new(Vec::new());
    image.write_to(&mut bytes, ImageFormat::Png).unwrap();
    bytes.into_inner()
}

/// Uploads a photo and returns its id. Different sizes make different photos.
async fn photo(app: &TestApp, size: u32) -> String {
    let part = Part::bytes(png(size, size)).file_name("a.png");
    let response = app
        .server
        .post("/api/assets")
        .multipart(MultipartForm::new().add_part("file", part))
        .await;
    response.assert_status(StatusCode::CREATED);
    response.json::<Value>()["id"].as_str().unwrap().to_owned()
}

fn document(items: Vec<Value>) -> Value {
    json!({ "version": 1, "width": 800, "height": 600, "items": items })
}

/// A photo item, or an empty frame.
fn frame(asset: Option<&str>) -> Value {
    let content = asset.map(|id| json!({ "assetId": id, "fit": "cover" }));
    json!({ "kind": "photo", "content": content })
}

async fn post(app: &TestApp, name: &str, doc: &Value) -> TestResponse {
    app.server
        .post("/api/designs")
        .json(&json!({ "name": name, "doc": doc }))
        .await
}

/// Creates a design and returns it.
async fn create(app: &TestApp, name: &str, doc: &Value) -> Value {
    let response = post(app, name, doc).await;
    response.assert_status(StatusCode::CREATED);
    response.json()
}

fn url(design: &Value) -> String {
    format!("/api/designs/{}", design["id"].as_str().unwrap())
}

async fn open(app: &TestApp, design: &Value) -> Value {
    let response = app.server.get(&url(design)).await;
    response.assert_status_ok();
    response.json()
}

async fn save(app: &TestApp, design: &Value, revision: i64, doc: &Value) -> TestResponse {
    app.server
        .put(&url(design))
        .json(&json!({ "revision": revision, "doc": doc }))
        .await
}

async fn rename(app: &TestApp, design: &Value, name: &str) -> TestResponse {
    app.server
        .patch(&url(design))
        .json(&json!({ "name": name }))
        .await
}

async fn put_thumbnail(app: &TestApp, design: &Value, bytes: Vec<u8>) -> TestResponse {
    app.server
        .put(&format!("{}/thumbnail", url(design)))
        .bytes(Bytes::from(bytes))
        .await
}

async fn get_thumbnail(app: &TestApp, design: &Value) -> TestResponse {
    app.server
        .get(&format!("{}/thumbnail?v=1", url(design)))
        .await
}

async fn list(app: &TestApp, query: &str) -> Value {
    let response = app.server.get(&format!("/api/designs?{query}")).await;
    response.assert_status_ok();
    response.json()
}

fn names(page: &Value) -> Vec<&str> {
    let items = page["items"].as_array().unwrap();
    items.iter().map(|d| d["name"].as_str().unwrap()).collect()
}

/// The photos that `design_assets` holds for this design.
async fn used(app: &TestApp, design: &Value) -> Vec<String> {
    sqlx::query_scalar("SELECT asset_id FROM design_assets WHERE design_id = $1 ORDER BY 1")
        .bind(design["id"].as_str().unwrap())
        .fetch_all(&app.db)
        .await
        .unwrap()
}

fn error_code(response: &TestResponse) -> Value {
    response.json::<Value>()["error"]["code"].clone()
}

#[tokio::test]
async fn a_design_lives_its_whole_life() {
    let (app, user) = signed_in().await;
    let asset = photo(&app, 10).await;
    let mut doc = document(vec![frame(Some(&asset))]);
    // A number that a fast float parser gets wrong.
    doc["items"][0]["x"] = json!(1.0 / 3.0 * 1000.7);

    let shape = json!({ "kind": "star", "points": 5, "inner": 0.5 });
    doc["shape"] = shape.clone();

    let design = create(&app, "  Poster ", &doc).await;
    assert_eq!(design["shape"], shape);
    assert_eq!(design["name"], "Poster");
    assert_eq!(design["doc"], doc);
    assert_eq!(
        (&design["width"], &design["height"], &design["revision"]),
        (&json!(800), &json!(600), &json!(1))
    );
    assert_eq!(design["hasThumbnail"], false);
    assert_eq!(open(&app, &design).await, design);

    // The list has no documents.
    let page = list(&app, "").await;
    assert_eq!(names(&page), ["Poster"]);
    assert!(page["items"][0].get("doc").is_none());
    assert_eq!(page["items"][0]["shape"], shape);

    doc["width"] = json!(1000);
    let response = save(&app, &design, 1, &doc).await;
    response.assert_status_ok();
    let saved = response.json::<Value>();
    assert_eq!(
        (&saved["revision"], &saved["width"]),
        (&json!(2), &json!(1000))
    );
    assert!(saved.get("doc").is_none());

    let renamed = rename(&app, &design, "Flyer").await.json::<Value>();
    assert_eq!(
        (&renamed["name"], &renamed["revision"]),
        (&json!("Flyer"), &json!(2))
    );
    assert_eq!(renamed["shape"], shape);
    for name in ["", "  ", &"a".repeat(121)] {
        let response = rename(&app, &design, name).await;
        response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(response.json::<Value>()["error"]["fields"]["name"].is_string());
    }

    put_thumbnail(&app, &design, png(40, 40))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let response = app
        .server
        .post(&format!("{}/duplicate", url(&design)))
        .await;
    response.assert_status(StatusCode::CREATED);
    let copy = response.json::<Value>();
    assert_ne!(copy["id"], design["id"]);
    assert_eq!(copy["name"], "Flyer copy");
    assert_eq!(copy["revision"], 1);
    assert_eq!(copy["hasThumbnail"], true);
    assert_eq!(copy["doc"], doc);
    assert_eq!(used(&app, &copy).await, std::slice::from_ref(&asset));
    assert_eq!(
        get_thumbnail(&app, &copy).await.as_bytes(),
        get_thumbnail(&app, &design).await.as_bytes()
    );

    app.server
        .delete(&url(&design))
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let response = app.server.get(&url(&design)).await;
    response.assert_status(StatusCode::NOT_FOUND);
    assert_eq!(names(&list(&app, "").await), ["Flyer copy"]);
    let folder = app.data_dir.join("thumbs").join(user);
    assert_eq!(fs::read_dir(folder).unwrap().count(), 1);

    // The photo is free again once no design uses it.
    let asset_url = format!("/api/assets/{asset}");
    let response = app.server.delete(&asset_url).await;
    assert_eq!(error_code(&response), "ASSET_IN_USE");
    app.server.delete(&url(&copy)).await;
    app.server
        .delete(&asset_url)
        .await
        .assert_status(StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn an_old_revision_cannot_overwrite_a_newer_document() {
    let (app, _) = signed_in().await;
    let design = create(&app, "A", &document(vec![])).await;
    let newer = document(vec![frame(None)]);
    save(&app, &design, 1, &newer).await.assert_status_ok();

    let asset = photo(&app, 10).await;
    let response = save(&app, &design, 1, &document(vec![frame(Some(&asset))])).await;
    response.assert_status(StatusCode::CONFLICT);
    assert_eq!(error_code(&response), "REVISION_CONFLICT");
    let kept = open(&app, &design).await;
    assert_eq!((&kept["doc"], &kept["revision"]), (&newer, &json!(2)));
    assert!(used(&app, &design).await.is_empty());
}

#[tokio::test]
async fn of_two_saves_at_once_one_wins() {
    let (app, _) = signed_in().await;
    let design = create(&app, "A", &document(vec![])).await;
    for revision in 1..=10 {
        let doc = document(vec![]);
        let (a, b) = tokio::join!(
            save(&app, &design, revision, &doc),
            save(&app, &design, revision, &doc)
        );
        let mut statuses = [a.status_code(), b.status_code()];
        statuses.sort();
        assert_eq!(statuses, [StatusCode::OK, StatusCode::CONFLICT]);
    }
}

#[tokio::test]
async fn design_assets_follows_the_document() {
    let (app, _) = signed_in().await;
    let mut photos = [photo(&app, 10).await, photo(&app, 11).await];
    photos.sort();
    let [first, second] = &photos;

    // One photo twice, and an empty frame.
    let doc = document(vec![frame(Some(first)), frame(Some(first)), frame(None)]);
    let design = create(&app, "A", &doc).await;
    assert_eq!(used(&app, &design).await, std::slice::from_ref(first));

    let doc = document(vec![frame(Some(second)), frame(Some(first))]);
    save(&app, &design, 1, &doc).await.assert_status_ok();
    assert_eq!(used(&app, &design).await, photos);

    let doc = document(vec![frame(Some(second))]);
    save(&app, &design, 2, &doc).await.assert_status_ok();
    assert_eq!(used(&app, &design).await, std::slice::from_ref(second));

    save(&app, &design, 3, &document(vec![]))
        .await
        .assert_status_ok();
    assert!(used(&app, &design).await.is_empty());
}

#[tokio::test]
async fn a_photo_of_someone_else_is_refused() {
    let (app, _) = signed_in().await;
    let hers = photo(&app, 10).await;
    register(&app, "bob@example.com").await;
    let design = create(&app, "A", &document(vec![])).await;

    for id in [hers.as_str(), "no-such-id"] {
        let doc = document(vec![frame(Some(id))]);
        for response in [
            post(&app, "B", &doc).await,
            save(&app, &design, 1, &doc).await,
        ] {
            response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
            assert_eq!(error_code(&response), "VALIDATION_FAILED");
            let body = response.json::<Value>();
            let message = body["error"]["fields"]["doc"].as_str().unwrap();
            assert!(message.contains(id), "{message}");
        }
    }
    // Nothing was stored.
    assert_eq!(names(&list(&app, "").await), ["A"]);
    assert_eq!(open(&app, &design).await["revision"], 1);
}

#[tokio::test]
async fn a_document_is_checked() {
    let (app, _) = signed_in().await;
    let changed = |key: &str, value: Value| {
        let mut doc = document(vec![]);
        doc[key] = value;
        doc
    };
    let mut bad = vec![
        json!(null),
        json!([]),
        changed("version", json!(2)),
        changed("items", json!(null)),
        document(vec![frame(None); 501]),
        document(vec![json!({ "kind": "photo", "content": {} })]),
    ];
    for side in ["width", "height"] {
        for value in [json!(15), json!(8001), json!(100.5), json!("100")] {
            bad.push(changed(side, value));
        }
    }
    for name in ["", "  ", &"a".repeat(121)] {
        let response = post(&app, name, &document(vec![])).await;
        response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(response.json::<Value>()["error"]["fields"]["name"].is_string());
    }
    for doc in bad {
        let response = post(&app, "A", &doc).await;
        response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    }
    for doc in [
        document(vec![frame(None); 500]),
        changed("width", json!(16)),
        changed("height", json!(8000)),
    ] {
        create(&app, "A", &doc).await;
    }
}

#[tokio::test]
async fn a_document_over_2_mb_is_refused() {
    let (app, _) = signed_in().await;
    let design = create(&app, "A", &document(vec![])).await;
    let of_size = |bytes: usize| {
        let mut doc = document(vec![]);
        doc["note"] = json!("");
        let empty = doc.to_string().len();
        doc["note"] = json!("a".repeat(bytes - empty));
        doc
    };
    let limit = 2 * 1024 * 1024;

    // Just over, and over the limit of the whole request.
    for size in [limit + 1, limit + 100 * 1024] {
        let doc = of_size(size);
        for response in [
            post(&app, "B", &doc).await,
            save(&app, &design, 1, &doc).await,
        ] {
            response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
            assert_eq!(error_code(&response), "FILE_TOO_LARGE");
        }
    }
    save(&app, &design, 1, &of_size(limit))
        .await
        .assert_status_ok();
}

#[tokio::test]
async fn another_users_design_is_not_found_by_any_call() {
    let (app, _) = signed_in().await;
    let design = create(&app, "Hers", &document(vec![])).await;
    put_thumbnail(&app, &design, png(40, 40)).await;

    register(&app, "bob@example.com").await;
    let url = url(&design);
    for response in [
        app.server.get(&url).await,
        save(&app, &design, 1, &document(vec![])).await,
        save(&app, &design, 7, &document(vec![])).await,
        rename(&app, &design, "His").await,
        app.server.post(&format!("{url}/duplicate")).await,
        app.server.delete(&url).await,
        put_thumbnail(&app, &design, png(40, 40)).await,
        get_thumbnail(&app, &design).await,
    ] {
        response.assert_status(StatusCode::NOT_FOUND);
        assert_eq!(error_code(&response), "NOT_FOUND");
    }
    assert!(names(&list(&app, "").await).is_empty());
    let left: (i64, String, i64) =
        sqlx::query_as("SELECT COUNT(*), MAX(name), MAX(revision) FROM designs")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(left, (1, "Hers".to_owned(), 1));

    let response = app.server.get(&url).clear_cookies().await;
    response.assert_status(StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn the_list_is_paged_with_the_last_changed_first() {
    let (app, _) = signed_in().await;
    let mut designs = Vec::new();
    for name in ["a", "b", "c", "d", "e"] {
        designs.push(create(&app, name, &document(vec![])).await);
    }
    // Two share a time, so a page can end between them.
    for (design, time) in designs.iter().zip([5, 3, 3, 2, 1]) {
        sqlx::query("UPDATE designs SET updated_at = $1 WHERE id = $2")
            .bind(time)
            .bind(design["id"].as_str().unwrap())
            .execute(&app.db)
            .await
            .unwrap();
    }
    // Saving brings a design to the front.
    save(&app, &designs[3], 1, &document(vec![]))
        .await
        .assert_status_ok();

    let mut seen = Vec::new();
    let mut query = "limit=2".to_owned();
    loop {
        let page = list(&app, &query).await;
        seen.extend(names(&page).into_iter().map(str::to_owned));
        match page["nextCursor"].as_str() {
            Some(cursor) => query = format!("limit=2&cursor={cursor}"),
            None => break,
        }
    }
    assert_eq!(seen, ["d", "a", "c", "b", "e"]);
    for query in ["limit=0", "limit=101", "cursor=!"] {
        let response = app.server.get(&format!("/api/designs?{query}")).await;
        response.assert_status(StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
async fn a_thumbnail_is_made_again_from_what_is_sent() {
    let (app, _) = signed_in().await;
    let design = create(&app, "A", &document(vec![])).await;
    get_thumbnail(&app, &design)
        .await
        .assert_status(StatusCode::NOT_FOUND);

    // Extra bytes after the image must not be stored.
    let mut sent = png(1024, 256);
    sent.extend_from_slice(b"<script>");
    put_thumbnail(&app, &design, sent)
        .await
        .assert_status(StatusCode::NO_CONTENT);
    let response = get_thumbnail(&app, &design).await;
    response.assert_status_ok();
    response.assert_header(header::CONTENT_TYPE, "image/png");
    response.assert_header(header::CACHE_CONTROL, "private, no-cache");
    let stored = response.as_bytes();
    assert!(!stored.windows(8).any(|w| w == b"<script>"));
    let image = image::load_from_memory_with_format(stored, ImageFormat::Png).unwrap();
    assert_eq!((image.width(), image.height()), (512, 128));
    assert_eq!(open(&app, &design).await["hasThumbnail"], true);

    let etag = response.header(header::ETAG);
    let thumbnail_url = format!("{}/thumbnail?v=1", url(&design));
    app.server
        .get(&thumbnail_url)
        .add_header(header::IF_NONE_MATCH, etag.clone())
        .await
        .assert_status(StatusCode::NOT_MODIFIED);
    // A new thumbnail replaces it under the same address.
    put_thumbnail(&app, &design, png(20, 30)).await;
    // A small one is not scaled up.
    let small = get_thumbnail(&app, &design).await;
    let small = image::load_from_memory(small.as_bytes()).unwrap();
    assert_eq!((small.width(), small.height()), (20, 30));
    // A thumbnail is no change of the design.
    let after = open(&app, &design).await;
    assert_eq!(after["revision"], design["revision"]);
    assert_eq!(after["updatedAt"], design["updatedAt"]);
    let response = app
        .server
        .get(&thumbnail_url)
        .add_header(header::IF_NONE_MATCH, etag)
        .await;
    response.assert_status_ok();

    for (bytes, status, code) in [
        (
            b"not an image".to_vec(),
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "UNSUPPORTED_IMAGE",
        ),
        (
            png(5000, 1),
            StatusCode::PAYLOAD_TOO_LARGE,
            "IMAGE_TOO_LARGE",
        ),
        (
            vec![0; 1024 * 1024 + 1],
            StatusCode::PAYLOAD_TOO_LARGE,
            "FILE_TOO_LARGE",
        ),
    ] {
        let response = put_thumbnail(&app, &design, bytes).await;
        response.assert_status(status);
        assert_eq!(error_code(&response), code);
    }
}

#[tokio::test]
async fn a_long_name_still_fits_its_copy() {
    let (app, _) = signed_in().await;
    let design = create(&app, &"ș".repeat(120), &document(vec![])).await;
    let response = app
        .server
        .post(&format!("{}/duplicate", url(&design)))
        .await;
    response.assert_status(StatusCode::CREATED);
    let name = format!("{} copy", "ș".repeat(115));
    assert_eq!(response.json::<Value>()["name"], name.as_str());
}
