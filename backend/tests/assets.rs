mod common;

use std::fs;
use std::io::Cursor;

use axum::http::{StatusCode, header};
use axum_test::TestResponse;
use axum_test::multipart::{MultipartForm, Part};
use common::TestApp;
use image::{DynamicImage, ImageFormat, Rgb, RgbImage, Rgba, RgbaImage};
use photo_editor::assets::name_key;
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

fn form(bytes: &[u8], file_name: &str) -> MultipartForm {
    let part = Part::bytes(bytes.to_vec()).file_name(file_name);
    MultipartForm::new().add_part("file", part)
}

async fn send(app: &TestApp, form: MultipartForm) -> TestResponse {
    app.server.post("/api/assets").multipart(form).await
}

async fn upload(app: &TestApp, bytes: &[u8], file_name: &str) -> Value {
    let response = send(app, form(bytes, file_name)).await;
    response.assert_status(StatusCode::CREATED);
    response.json()
}

async fn download(app: &TestApp, asset: &Value, which: &str) -> TestResponse {
    let id = asset["id"].as_str().unwrap();
    app.server.get(&format!("/api/assets/{id}/{which}")).await
}

async fn thumbnail(app: &TestApp, asset: &Value) -> DynamicImage {
    let response = download(app, asset, "thumb").await;
    response.assert_status_ok();
    response.assert_header(header::CONTENT_TYPE, "image/webp");
    image::load_from_memory_with_format(response.as_bytes(), ImageFormat::WebP).unwrap()
}

async fn count(app: &TestApp) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM assets")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

fn error_code(response: &TestResponse) -> Value {
    response.json::<Value>()["error"]["code"].clone()
}

fn encoded(image: DynamicImage, format: ImageFormat) -> Vec<u8> {
    let mut bytes = Cursor::new(Vec::new());
    image.write_to(&mut bytes, format).unwrap();
    bytes.into_inner()
}

/// The left half is opaque red, the right half is clear.
fn transparent_png(width: u32, height: u32) -> Vec<u8> {
    let image = RgbaImage::from_fn(width, height, |x, _| {
        Rgba([255, 0, 0, if x < width / 2 { 255 } else { 0 }])
    });
    encoded(image.into(), ImageFormat::Png)
}

/// The left half is red, the right half is blue.
fn two_colours(width: u32, height: u32) -> DynamicImage {
    RgbImage::from_fn(width, height, |x, _| {
        Rgb(if x < width / 2 {
            [255, 0, 0]
        } else {
            [0, 0, 255]
        })
    })
    .into()
}

/// A JPEG with an EXIF block that holds only the orientation.
fn jpeg_with_orientation(width: u32, height: u32, orientation: u8) -> Vec<u8> {
    let jpeg = encoded(two_colours(width, height), ImageFormat::Jpeg);
    #[rustfmt::skip]
    let exif = [
        0xFF, 0xE1, 0, 34, b'E', b'x', b'i', b'f', 0, 0,
        b'M', b'M', 0, 42, 0, 0, 0, 8,                          // big-endian TIFF, first IFD at 8
        0, 1,                                                   // one entry:
        0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0,     // Orientation, one SHORT
        0, 0, 0, 0,                                             // no next IFD
    ];
    // After the start-of-image marker.
    [&jpeg[..2], &exif, &jpeg[2..]].concat()
}

/// The start of a PNG that claims this size, with no pixel data.
fn png_header(width: u32, height: u32) -> Vec<u8> {
    fn chunk(kind: &[u8], data: &[u8]) -> Vec<u8> {
        let body = [kind, data].concat();
        let crc = !body.iter().fold(!0u32, |crc, byte| {
            (0..8).fold(crc ^ u32::from(*byte), |crc, _| {
                (crc >> 1) ^ (0xEDB8_8320 * (crc & 1))
            })
        });
        [
            &(data.len() as u32).to_be_bytes()[..],
            &body,
            &crc.to_be_bytes(),
        ]
        .concat()
    }
    // 8 bits, RGBA.
    let ihdr = [
        &width.to_be_bytes()[..],
        &height.to_be_bytes(),
        &[8, 6, 0, 0, 0],
    ]
    .concat();
    [
        &b"\x89PNG\r\n\x1a\n"[..],
        &chunk(b"IHDR", &ihdr),
        &chunk(b"IDAT", &[]),
    ]
    .concat()
}

#[tokio::test]
async fn a_png_keeps_its_transparency_and_its_bytes() {
    let (app, user) = signed_in().await;
    let png = transparent_png(800, 200);

    let asset = upload(&app, &png, "Floare Roșie.png").await;
    assert_eq!(asset["kind"], "upload");
    assert_eq!(asset["name"], "Floare Roșie");
    assert_eq!(asset["mime"], "image/png");
    assert_eq!(asset["byteSize"], png.len());
    assert_eq!(
        (&asset["width"], &asset["height"]),
        (&json!(800), &json!(200))
    );
    assert_eq!(asset["sourceAssetId"], Value::Null);

    let file = download(&app, &asset, "file").await;
    file.assert_status_ok();
    assert_eq!(file.as_bytes().as_ref(), png);
    file.assert_header(header::CONTENT_TYPE, "image/png");
    file.assert_header(header::CONTENT_LENGTH, png.len().to_string());
    file.assert_header(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    file.assert_header(
        header::CACHE_CONTROL,
        "private, max-age=31536000, immutable",
    );

    let thumb = thumbnail(&app, &asset).await.into_rgba8();
    assert_eq!(thumb.dimensions(), (400, 100));
    assert_eq!(thumb.get_pixel(10, 50).0, [255, 0, 0, 255]);
    assert_eq!(thumb.get_pixel(390, 50).0[3], 0);

    let id = asset["id"].as_str().unwrap();
    let shown = app.server.get(&format!("/api/assets/{id}")).await;
    assert_eq!(shown.json::<Value>(), asset);

    let name_key: String = sqlx::query_scalar("SELECT name_key FROM assets")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(name_key, "floare rosie");
    // Only the two files of the asset, no leftovers.
    let folder = app.data_dir.join("assets").join(user);
    assert_eq!(fs::read_dir(folder).unwrap().count(), 2);
}

#[tokio::test]
async fn jpeg_and_webp_are_accepted_whatever_their_name_says() {
    let (app, _) = signed_in().await;
    for (format, mime) in [
        (ImageFormat::Jpeg, "image/jpeg"),
        (ImageFormat::WebP, "image/webp"),
    ] {
        let bytes = encoded(two_colours(60, 40), format);
        let asset = upload(&app, &bytes, "wrong.png").await;
        assert_eq!(asset["mime"], mime);
        assert_eq!(
            (&asset["width"], &asset["height"]),
            (&json!(60), &json!(40))
        );
        // A small image is not scaled up.
        let thumb = thumbnail(&app, &asset).await;
        assert_eq!((thumb.width(), thumb.height()), (60, 40));
        let file = download(&app, &asset, "file").await;
        assert_eq!(file.as_bytes().as_ref(), bytes);
    }
}

#[tokio::test]
async fn exif_orientation_swaps_width_and_height() {
    let (app, _) = signed_in().await;
    // 6: a quarter turn clockwise, so the left half ends up on top.
    let jpeg = jpeg_with_orientation(600, 300, 6);

    let asset = upload(&app, &jpeg, "phone.jpg").await;
    assert_eq!(
        (&asset["width"], &asset["height"]),
        (&json!(300), &json!(600))
    );
    let thumb = thumbnail(&app, &asset).await.into_rgb8();
    assert_eq!(thumb.dimensions(), (200, 400));
    let [top, bottom] = [50, 350].map(|y| thumb.get_pixel(100, y).0);
    assert!(top[0] > 200 && top[2] < 50, "{top:?}");
    assert!(bottom[2] > 200 && bottom[0] < 50, "{bottom:?}");
    let file = download(&app, &asset, "file").await;
    assert_eq!(file.as_bytes().as_ref(), jpeg);
}

#[tokio::test]
async fn a_file_that_is_not_a_supported_image_is_refused() {
    let (app, _) = signed_in().await;
    let cut_off = &transparent_png(40, 40)[..50];
    for bytes in [
        &b"just some text"[..],
        b"GIF89a\x01\0\x01\0\0\0\0;",
        cut_off,
        b"",
    ] {
        let response = send(&app, form(bytes, "photo.png")).await;
        response.assert_status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(error_code(&response), "UNSUPPORTED_IMAGE");
    }
    assert_eq!(count(&app).await, 0);
}

#[tokio::test]
async fn a_file_over_25_mb_is_refused() {
    let (app, _) = signed_in().await;
    let limit = 25 * 1024 * 1024;

    let response = send(&app, form(&vec![0; limit + 1], "big.png")).await;
    response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(error_code(&response), "FILE_TOO_LARGE");

    // Over the limit of the whole request, which other fields count towards.
    let long_name = "a".repeat(26 * 1024 * 1024);
    let response = send(&app, MultipartForm::new().add_text("name", long_name)).await;
    response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(error_code(&response), "FILE_TOO_LARGE");

    // At the limit the size is fine, and the content is looked at.
    let response = send(&app, form(&vec![0; limit], "big.png")).await;
    response.assert_status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
}

#[tokio::test]
async fn too_many_pixels_are_refused_from_the_header_alone() {
    let (app, _) = signed_in().await;
    // There is no pixel data, so decoding pixels would answer 415 instead.
    for (width, height) in [(50_000, 50_000), (12_001, 1), (1, 12_001), (10_000, 5_001)] {
        let response = send(&app, form(&png_header(width, height), "bomb.png")).await;
        response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(error_code(&response), "IMAGE_TOO_LARGE", "{width}x{height}");
    }
}

#[tokio::test]
async fn the_quota_is_checked() {
    let png = transparent_png(40, 40);
    let jpeg = encoded(two_colours(40, 40), ImageFormat::Jpeg);
    let app = TestApp::with(|config| config.user_quota_mb = 0).await;
    register(&app, "ana@example.com").await;

    let response = send(&app, form(&png, "a.png")).await;
    response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(error_code(&response), "QUOTA_EXCEEDED");
    assert_eq!(count(&app).await, 0);
    assert!(!app.data_dir.join("assets").exists());

    // Room for one byte less than both files together.
    let app = TestApp::with(|config| config.user_quota_mb = 1).await;
    let user = register(&app, "ana@example.com").await;
    upload(&app, &png, "a.png").await;
    sqlx::query("UPDATE assets SET byte_size = $1")
        .bind(1024 * 1024 - jpeg.len() as i64 + 1)
        .execute(&app.db)
        .await
        .unwrap();
    let response = send(&app, form(&jpeg, "b.jpg")).await;
    assert_eq!(error_code(&response), "QUOTA_EXCEEDED");
    // A photo that is stored already takes no more room.
    send(&app, form(&png, "a.png")).await.assert_status_ok();
    let folder = app.data_dir.join("assets").join(user);
    assert_eq!(fs::read_dir(folder).unwrap().count(), 2);
}

#[tokio::test]
async fn the_same_photo_is_stored_once_and_saved_pngs_each_time() {
    let (app, _) = signed_in().await;
    let png = transparent_png(40, 40);

    let first = upload(&app, &png, "first.png").await;
    let again = send(&app, form(&png, "again.png")).await;
    again.assert_status_ok();
    assert_eq!(again.json::<Value>(), first);
    assert_eq!(count(&app).await, 1);

    let source = first["id"].as_str().unwrap();
    for _ in 0..2 {
        let cutout = form(&png, "cut.png")
            .add_text("kind", "cutout")
            .add_text("name", "  My cat  ")
            .add_text("sourceAssetId", source);
        let response = send(&app, cutout).await;
        response.assert_status(StatusCode::CREATED);
        let cutout = response.json::<Value>();
        assert_eq!(cutout["kind"], "cutout");
        assert_eq!(cutout["name"], "My cat");
        assert_eq!(cutout["sourceAssetId"], source);
    }
    assert_eq!(count(&app).await, 3);
}

#[tokio::test]
async fn simultaneous_uploads_of_one_photo_give_one_row() {
    let (app, user) = signed_in().await;
    let png = transparent_png(1000, 1000);

    let (a, b) = tokio::join!(
        send(&app, form(&png, "a.png")),
        send(&app, form(&png, "b.png"))
    );
    let mut statuses = [a.status_code(), b.status_code()];
    statuses.sort();
    assert_eq!(statuses, [StatusCode::OK, StatusCode::CREATED]);
    assert_eq!(a.json::<Value>()["id"], b.json::<Value>()["id"]);
    assert_eq!(count(&app).await, 1);
    let folder = app.data_dir.join("assets").join(user);
    assert_eq!(fs::read_dir(folder).unwrap().count(), 2);
}

#[tokio::test]
async fn simultaneous_uploads_of_one_photo_fit_where_one_does() {
    let png = transparent_png(1000, 1000);
    let app = TestApp::with(|config| config.user_quota_mb = 1).await;
    register(&app, "ana@example.com").await;
    // Fill the storage so that there is room for the photo once.
    upload(&app, &transparent_png(40, 40), "filler.png").await;
    sqlx::query("UPDATE assets SET byte_size = $1")
        .bind(1024 * 1024 - png.len() as i64)
        .execute(&app.db)
        .await
        .unwrap();

    let (a, b) = tokio::join!(
        send(&app, form(&png, "a.png")),
        send(&app, form(&png, "b.png"))
    );
    let mut statuses = [a.status_code(), b.status_code()];
    statuses.sort();
    assert_eq!(statuses, [StatusCode::OK, StatusCode::CREATED]);
    assert_eq!(count(&app).await, 2);
}

#[tokio::test]
async fn another_users_photo_is_never_revealed() {
    let (app, _) = signed_in().await;
    let png = transparent_png(40, 40);
    let hers = upload(&app, &png, "hers.png").await;
    let id = hers["id"].as_str().unwrap();

    register(&app, "bob@example.com").await;
    for path in ["", "/file", "/thumb"] {
        let response = app.server.get(&format!("/api/assets/{id}{path}")).await;
        response.assert_status(StatusCode::NOT_FOUND);
        assert_eq!(error_code(&response), "NOT_FOUND");
    }

    let cutout = form(&png, "cut.png")
        .add_text("kind", "cutout")
        .add_text("sourceAssetId", id);
    let response = send(&app, cutout).await;
    response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(error_code(&response), "VALIDATION_FAILED");
    assert!(response.json::<Value>()["error"]["fields"]["sourceAssetId"].is_string());

    // The identical file is a new photo of his own.
    let his = upload(&app, &png, "his.png").await;
    assert_ne!(his["id"], hers["id"]);
    assert_eq!(his["name"], "his");
}

#[tokio::test]
async fn bad_requests_and_signed_out_requests_are_refused() {
    let (app, _) = signed_in().await;
    let png = transparent_png(40, 40);

    let response = send(&app, MultipartForm::new().add_text("name", "x")).await;
    response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let response = send(&app, form(&png, "a.png").add_text("kind", "other")).await;
    response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
    let response = app.server.post("/api/assets").json(&json!({})).await;
    response.assert_status(StatusCode::BAD_REQUEST);
    assert_eq!(error_code(&response), "BAD_REQUEST");

    let asset = upload(&app, &png, "a.png").await;
    let id = asset["id"].as_str().unwrap();
    for path in ["", "/file", "/thumb"] {
        let path = format!("/api/assets/{id}{path}");
        let response = app.server.get(&path).clear_cookies().await;
        response.assert_status(StatusCode::UNAUTHORIZED);
    }
    let response = app
        .server
        .post("/api/assets")
        .clear_cookies()
        .multipart(form(&png, "a.png"))
        .await;
    response.assert_status(StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn a_cached_file_is_not_sent_again() {
    let (app, _) = signed_in().await;
    let asset = upload(&app, &transparent_png(40, 40), "a.png").await;
    let id = asset["id"].as_str().unwrap();

    let sha256: String = sqlx::query_scalar("SELECT sha256 FROM assets")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let mut tags = Vec::new();
    for which in ["file", "thumb"] {
        let etag = download(&app, &asset, which).await.header(header::ETAG);
        let response = app
            .server
            .get(&format!("/api/assets/{id}/{which}"))
            .add_header(header::IF_NONE_MATCH, etag.clone())
            .await;
        response.assert_status(StatusCode::NOT_MODIFIED);
        assert!(response.as_bytes().is_empty());
        tags.push(etag);
    }
    assert_eq!(tags[0], format!("\"{sha256}\"").as_str());
    assert_eq!(tags[1], format!("\"{sha256}-thumb\"").as_str());
}

/// Adds a row without files, to choose its time and to be quick.
async fn insert(app: &TestApp, user: &str, id: &str, name: &str, kind: &str, created_at: i64) {
    sqlx::query(
        "INSERT INTO assets (id, user_id, kind, name, name_key, mime, byte_size, width, height,
                             sha256, created_at)
         VALUES ($1, $2, $3, $4, $5, 'image/png', 1, 1, 1, $1, $6)",
    )
    .bind(id)
    .bind(user)
    .bind(kind)
    .bind(name)
    .bind(name_key(name))
    .bind(created_at)
    .execute(&app.db)
    .await
    .unwrap();
}

/// Reads every page of the list, and returns the ids in the order they came.
async fn all_ids(app: &TestApp, query: &[(&str, &str)]) -> Vec<String> {
    let mut ids = Vec::new();
    let mut cursor = None;
    loop {
        let mut request = app.server.get("/api/assets");
        for (key, value) in query {
            request = request.add_query_param(key, value);
        }
        if let Some(cursor) = &cursor {
            request = request.add_query_param("cursor", cursor);
        }
        let response = request.await;
        response.assert_status_ok();
        let page = response.json::<Value>();
        let items = page["items"].as_array().unwrap();
        ids.extend(
            items
                .iter()
                .map(|item| item["id"].as_str().unwrap().to_owned()),
        );
        match page["nextCursor"].as_str() {
            Some(next) => cursor = Some(next.to_owned()),
            None => return ids,
        }
    }
}

/// The names found by this search, sorted.
async fn found(app: &TestApp, q: &str) -> Vec<String> {
    let response = app.server.get("/api/assets").add_query_param("q", q).await;
    response.assert_status_ok();
    let page = response.json::<Value>();
    let mut names: Vec<String> = page["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["name"].as_str().unwrap().to_owned())
        .collect();
    names.sort();
    names
}

async fn rename(app: &TestApp, id: &str, name: &str) -> TestResponse {
    app.server
        .patch(&format!("/api/assets/{id}"))
        .json(&json!({ "name": name }))
        .await
}

async fn delete(app: &TestApp, id: &str) -> TestResponse {
    app.server.delete(&format!("/api/assets/{id}")).await
}

/// Adds a design that uses the asset, as saving one does.
async fn use_in_design(app: &TestApp, user: &str, design: &str, asset: &str) {
    sqlx::query(
        "INSERT INTO designs (id, user_id, name, width, height, doc, schema_version,
                              created_at, updated_at)
         VALUES ($1, $2, 'Design', 100, 100, '{}', 1, 0, 0)",
    )
    .bind(design)
    .bind(user)
    .execute(&app.db)
    .await
    .unwrap();
    sqlx::query("INSERT INTO design_assets (design_id, asset_id) VALUES ($1, $2)")
        .bind(design)
        .bind(asset)
        .execute(&app.db)
        .await
        .unwrap();
}

#[tokio::test]
async fn pages_have_no_gap_and_no_repeat() {
    let (app, user) = signed_in().await;
    // Groups of 7 share a time, so pages of 50 end inside a group.
    let mut newest_first = Vec::new();
    for n in 0..120 {
        let kind = if n % 3 == 0 { "cutout" } else { "upload" };
        let id = format!("asset-{n:03}");
        insert(&app, &user, &id, "Photo", kind, 1000 + n / 7).await;
        newest_first.insert(0, (id, kind));
    }
    let of = |wanted: Option<&str>| -> Vec<String> {
        newest_first
            .iter()
            .filter(|(_, kind)| wanted.is_none_or(|wanted| wanted == *kind))
            .map(|(id, _)| id.clone())
            .collect()
    };

    assert_eq!(all_ids(&app, &[("limit", "50")]).await, of(None));
    // 50 is the default.
    let page = app.server.get("/api/assets").await.json::<Value>();
    assert_eq!(page["items"].as_array().unwrap().len(), 50);
    // 40 cutouts: the last page is exactly full.
    for kind in ["cutout", "upload"] {
        let ids = all_ids(&app, &[("kind", kind), ("limit", "20")]).await;
        assert_eq!(ids, of(Some(kind)));
    }
    let page = app
        .server
        .get("/api/assets")
        .add_query_param("kind", "cutout")
        .add_query_param("limit", "40")
        .await
        .json::<Value>();
    assert_eq!(page["nextCursor"], Value::Null);
}

#[tokio::test]
async fn a_bad_list_request_is_refused() {
    let (app, _) = signed_in().await;
    for query in [
        "limit=0",
        "limit=101",
        "limit=ten",
        "kind=other",
        "cursor=!!!",
        // "hello", and "soon:id".
        "cursor=aGVsbG8",
        "cursor=c29vbjppZA",
        "cursor=",
    ] {
        let response = app.server.get(&format!("/api/assets?{query}")).await;
        response.assert_status(StatusCode::BAD_REQUEST);
        assert_eq!(error_code(&response), "BAD_REQUEST", "{query}");
    }
    app.server
        .get("/api/assets?limit=100")
        .await
        .assert_status_ok();
    let response = app.server.get("/api/assets").clear_cookies().await;
    response.assert_status(StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn search_finds_every_word_ignoring_capitals_and_accents() {
    let (app, user) = signed_in().await;
    let names = ["Floare Roșie", "rosie garden", "100% wool", "a_b", "Sea"];
    for (n, name) in names.iter().enumerate() {
        insert(&app, &user, &n.to_string(), name, "upload", n as i64).await;
    }

    for q in ["floare", "FLOARE", "floáre", "rosie floare", "Roșie  Flo"] {
        assert_eq!(found(&app, q).await, ["Floare Roșie"], "{q}");
    }
    assert_eq!(found(&app, "roșie").await, ["Floare Roșie", "rosie garden"]);
    // Signs that are wildcards in `LIKE` are ordinary letters.
    assert_eq!(found(&app, "%").await, ["100% wool"]);
    assert_eq!(found(&app, "_").await, ["a_b"]);
    assert!(found(&app, "mountain").await.is_empty());
    assert!(found(&app, "floare mountain").await.is_empty());
    assert_eq!(found(&app, "   ").await.len(), names.len());
    // Words after the fifth are not looked at.
    assert_eq!(found(&app, "sea sea sea sea sea mountain").await, ["Sea"]);
}

#[tokio::test]
async fn search_results_are_paged() {
    let (app, user) = signed_in().await;
    for n in 0..9 {
        let name = if n % 2 == 0 { "Cat" } else { "Dog" };
        insert(&app, &user, &n.to_string(), name, "upload", n).await;
    }
    let ids = all_ids(&app, &[("q", "cat"), ("limit", "2")]).await;
    assert_eq!(ids, ["8", "6", "4", "2", "0"]);
}

#[tokio::test]
async fn another_users_photo_cannot_be_found_or_changed() {
    let (app, _) = signed_in().await;
    let hers = upload(&app, &transparent_png(40, 40), "Cat.png").await;
    let id = hers["id"].as_str().unwrap();

    register(&app, "bob@example.com").await;
    assert!(found(&app, "cat").await.is_empty());
    assert!(all_ids(&app, &[]).await.is_empty());
    for response in [rename(&app, id, "Mine").await, delete(&app, id).await] {
        response.assert_status(StatusCode::NOT_FOUND);
    }
    let name: String = sqlx::query_scalar("SELECT name FROM assets")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(name, "Cat");
}

#[tokio::test]
async fn renaming_changes_what_search_finds() {
    let (app, _) = signed_in().await;
    let asset = upload(&app, &transparent_png(40, 40), "Cat.png").await;
    let id = asset["id"].as_str().unwrap();

    let response = rename(&app, id, "  Câine mare ").await;
    response.assert_status_ok();
    let mut expected = asset.clone();
    expected["name"] = json!("Câine mare");
    assert_eq!(response.json::<Value>(), expected);
    assert_eq!(found(&app, "caine").await, ["Câine mare"]);
    assert!(found(&app, "cat").await.is_empty());

    rename(&app, id, &"ș".repeat(120)).await.assert_status_ok();
    for name in ["", "   ", &"a".repeat(121)] {
        let response = rename(&app, id, name).await;
        response.assert_status(StatusCode::UNPROCESSABLE_ENTITY);
        assert!(response.json::<Value>()["error"]["fields"]["name"].is_string());
    }
    let response = rename(&app, "no-such-id", "x").await;
    response.assert_status(StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_used_photo_cannot_be_deleted() {
    let (app, user) = signed_in().await;
    let asset = upload(&app, &transparent_png(40, 40), "a.png").await;
    let id = asset["id"].as_str().unwrap();
    use_in_design(&app, &user, "first", id).await;

    let response = delete(&app, id).await;
    response.assert_status(StatusCode::CONFLICT);
    assert_eq!(error_code(&response), "ASSET_IN_USE");
    let message = response.json::<Value>()["error"]["message"].clone();
    assert_eq!(message, "This photo is used in 1 design.");

    use_in_design(&app, &user, "second", id).await;
    let message = delete(&app, id).await.json::<Value>()["error"]["message"].clone();
    assert_eq!(message, "This photo is used in 2 designs.");
    download(&app, &asset, "file").await.assert_status_ok();
    download(&app, &asset, "thumb").await.assert_status_ok();

    sqlx::query("DELETE FROM designs")
        .execute(&app.db)
        .await
        .unwrap();
    delete(&app, id).await.assert_status(StatusCode::NO_CONTENT);
    assert_eq!(count(&app).await, 0);
    let folder = app.data_dir.join("assets").join(user);
    assert_eq!(fs::read_dir(folder).unwrap().count(), 0);
    delete(&app, id).await.assert_status(StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn deleting_an_original_keeps_its_cutout() {
    let (app, user) = signed_in().await;
    let png = transparent_png(40, 40);
    let original = upload(&app, &png, "a.png").await;
    let id = original["id"].as_str().unwrap();
    let cutout = form(&png, "cut.png")
        .add_text("kind", "cutout")
        .add_text("sourceAssetId", id);
    let cutout = send(&app, cutout).await.json::<Value>();
    // A file that is gone already does not stop the deletion.
    fs::remove_file(app.data_dir.join("assets").join(user).join(id)).unwrap();

    delete(&app, id).await.assert_status(StatusCode::NO_CONTENT);
    let cutout_id = cutout["id"].as_str().unwrap();
    let kept = app.server.get(&format!("/api/assets/{cutout_id}")).await;
    assert_eq!(kept.json::<Value>()["sourceAssetId"], Value::Null);
    download(&app, &cutout, "file").await.assert_status_ok();
}
