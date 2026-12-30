//! Background removal. The tests that need the model are ignored by default: get it with
//! `node scripts/fetch-model.mjs`, then run `cargo test --test cutout -- --ignored`.
//! `APP_TEST_MODEL` names the file if it is somewhere else.

mod common;

use std::collections::BTreeMap;
use std::env;
use std::fs::{self, File};
use std::io::{self, Cursor};
use std::path::{Path, PathBuf};
use std::time::Duration;

use axum::http::{StatusCode, header};
use axum_test::multipart::{MultipartForm, Part};
use common::TestApp;
use image::imageops;
use image::{GrayImage, ImageFormat, Rgb, RgbImage};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

const APPLE: &[u8] = include_bytes!("fixtures/apple.jpg");

async fn signed_in() -> TestApp {
    let app = TestApp::new().await;
    let body = json!({
        "email": "ana@example.com",
        "password": "long enough password",
        "displayName": "Ana",
    });
    app.server
        .post("/api/auth/register")
        .json(&body)
        .await
        .assert_status(StatusCode::CREATED);
    app
}

fn model_path(app: &TestApp) -> PathBuf {
    app.data_dir.join("models").join("isnet-general-use.onnx")
}

fn put_model(app: &TestApp) {
    let source = env::var_os("APP_TEST_MODEL").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join("../data/models/isnet-general-use.onnx"),
        PathBuf::from,
    );
    assert!(source.is_file(), "no model at {}", source.display());
    let target = model_path(app);
    fs::create_dir_all(target.parent().unwrap()).unwrap();
    // A link saves copying 179 MB, but only works on the same drive.
    if fs::hard_link(&source, &target).is_err() {
        fs::copy(&source, &target).unwrap();
    }
}

async fn request_mask(app: &TestApp, image: &[u8]) -> axum_test::TestResponse {
    app.server
        .post("/api/cutout/mask")
        .bytes(image.to_vec().into())
        .expect_failure()
        .await
}

async fn mask_of(app: &TestApp, image: &[u8]) -> GrayImage {
    let response = app
        .server
        .post("/api/cutout/mask")
        .bytes(image.to_vec().into())
        .await;
    response.assert_status_ok();
    assert_eq!(response.header(header::CONTENT_TYPE), "image/png");
    match image::load_from_memory(response.as_bytes()).unwrap() {
        image::DynamicImage::ImageLuma8(mask) => mask,
        other => panic!("not an 8-bit grey image: {:?}", other.color()),
    }
}

async fn cutout_available(app: &TestApp) -> Value {
    app.server.get("/api/health").await.json::<Value>()["cutoutAvailable"].clone()
}

fn assert_refused(response: &axum_test::TestResponse, status: StatusCode, code: &str) {
    response.assert_status(status);
    assert_eq!(response.json::<Value>()["error"]["code"], code);
}

#[tokio::test]
async fn needs_a_session() {
    let app = TestApp::new().await;
    let response = request_mask(&app, APPLE).await;
    assert_refused(&response, StatusCode::UNAUTHORIZED, "UNAUTHENTICATED");
}

#[tokio::test]
async fn without_the_model_everything_else_works() {
    let app = signed_in().await;
    assert_eq!(cutout_available(&app).await, false);

    let response = request_mask(&app, APPLE).await;
    assert_refused(
        &response,
        StatusCode::SERVICE_UNAVAILABLE,
        "CUTOUT_UNAVAILABLE",
    );

    let form = MultipartForm::new().add_part("file", Part::bytes(APPLE).file_name("apple.jpg"));
    app.server
        .post("/api/assets")
        .multipart(form)
        .await
        .assert_status(StatusCode::CREATED);
    app.server.get("/api/designs").await.assert_status_ok();
}

#[tokio::test]
async fn a_broken_model_is_reported_once_it_is_tried() {
    let app = signed_in().await;
    fs::create_dir_all(model_path(&app).parent().unwrap()).unwrap();
    fs::write(model_path(&app), "half a download").unwrap();
    // Nothing has read the file yet.
    assert_eq!(cutout_available(&app).await, true);

    for _ in 0..2 {
        let response = request_mask(&app, APPLE).await;
        assert_refused(
            &response,
            StatusCode::SERVICE_UNAVAILABLE,
            "CUTOUT_UNAVAILABLE",
        );
        assert_eq!(cutout_available(&app).await, false);
    }
}

#[tokio::test]
async fn refuses_more_than_5_mb() {
    let app = signed_in().await;
    let response = request_mask(&app, &vec![0; 5 * 1024 * 1024 + 1]).await;
    assert_refused(&response, StatusCode::PAYLOAD_TOO_LARGE, "FILE_TOO_LARGE");
}

#[tokio::test]
async fn refuses_a_bad_image_without_loading_the_model() {
    let app = signed_in().await;
    // Loading this would fail, and be reported by `cutoutAvailable`.
    fs::create_dir_all(model_path(&app).parent().unwrap()).unwrap();
    fs::write(model_path(&app), "not a model").unwrap();

    let response = request_mask(&app, b"GIF89a").await;
    assert_refused(
        &response,
        StatusCode::UNSUPPORTED_MEDIA_TYPE,
        "UNSUPPORTED_IMAGE",
    );
    let too_wide = encoded(&RgbImage::new(2049, 1), ImageFormat::Png);
    let response = request_mask(&app, &too_wide).await;
    assert_refused(&response, StatusCode::PAYLOAD_TOO_LARGE, "IMAGE_TOO_LARGE");
    assert_eq!(cutout_available(&app).await, true);
}

/// The mean of the mask in a rectangle.
fn mean(mask: &GrayImage, x: u32, y: u32, width: u32, height: u32) -> f64 {
    let part = imageops::crop_imm(mask, x, y, width, height).to_image();
    let sum: u64 = part.pixels().map(|pixel| u64::from(pixel.0[0])).sum();
    sum as f64 / f64::from(width * height)
}

/// The photo in the middle of a white canvas.
fn on_canvas(width: u32, height: u32) -> RgbImage {
    let apple = image::load_from_memory(APPLE).unwrap().into_rgb8();
    let mut canvas = RgbImage::from_pixel(width, height, Rgb([255, 255, 255]));
    let x = i64::from(width - apple.width()) / 2;
    let y = i64::from(height - apple.height()) / 2;
    imageops::overlay(&mut canvas, &apple, x, y);
    canvas
}

fn encoded(image: &RgbImage, format: ImageFormat) -> Vec<u8> {
    let mut bytes = Cursor::new(Vec::new());
    image.write_to(&mut bytes, format).unwrap();
    bytes.into_inner()
}

/// A JPEG with an EXIF block that says it is shown turned a quarter clockwise.
fn turned(image: &RgbImage) -> Vec<u8> {
    let jpeg = encoded(image, ImageFormat::Jpeg);
    #[rustfmt::skip]
    let exif = [
        0xFF, 0xE1, 0, 34, b'E', b'x', b'i', b'f', 0, 0,
        b'M', b'M', 0, 42, 0, 0, 0, 8,                  // big-endian TIFF, first IFD at 8
        0, 1,                                           // one entry:
        0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0,       // Orientation, one SHORT
        0, 0, 0, 0,                                     // no next IFD
    ];
    // After the start-of-image marker.
    [&jpeg[..2], &exif, &jpeg[2..]].concat()
}

#[tokio::test]
#[ignore = "needs the model"]
async fn finds_the_subject_of_a_photo() {
    let app = signed_in().await;
    put_model(&app);

    let mask = mask_of(&app, APPLE).await;

    let (width, height) = mask.dimensions();
    let subject = mean(
        &mask,
        width * 3 / 10,
        height * 3 / 10,
        width * 4 / 10,
        height * 4 / 10,
    );
    assert!(subject > 200.0, "subject: {subject}");
    let (side_x, side_y) = (width / 10, height / 10);
    for (x, y) in [
        (0, 0),
        (width - side_x, 0),
        (0, height - side_y),
        (width - side_x, height - side_y),
    ] {
        let background = mean(&mask, x, y, side_x, side_y);
        assert!(background < 30.0, "background at {x},{y}: {background}");
    }
    assert_eq!(cutout_available(&app).await, true);
}

#[tokio::test]
#[ignore = "needs the model"]
async fn mask_has_the_size_of_the_image() {
    let app = signed_in().await;
    put_model(&app);
    let landscape = on_canvas(640, 360);
    let portrait = on_canvas(360, 640);

    let mask = mask_of(&app, &encoded(&landscape, ImageFormat::Png)).await;
    assert_eq!(mask.dimensions(), (640, 360));
    let mask = mask_of(&app, &encoded(&portrait, ImageFormat::WebP)).await;
    assert_eq!(mask.dimensions(), (360, 640));
    let mask = mask_of(&app, &turned(&landscape)).await;
    assert_eq!(mask.dimensions(), (360, 640));
}

/// Every file below `folder`, with the hash of its content. SQLite's shared memory file is scratch space that
/// changes when the database is only read.
fn hashes(folder: &Path, files: &mut BTreeMap<PathBuf, String>) {
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            hashes(&path, files);
        } else if !path.to_string_lossy().ends_with("-shm") {
            let mut hash = Sha256::new();
            io::copy(&mut File::open(&path).unwrap(), &mut hash).unwrap();
            files.insert(path, format!("{:x}", hash.finalize()));
        }
    }
}

#[tokio::test]
#[ignore = "needs the model"]
async fn nothing_is_written_to_the_data_folder() {
    let app = signed_in().await;
    put_model(&app);
    let (mut before, mut after) = (BTreeMap::new(), BTreeMap::new());

    hashes(&app.data_dir, &mut before);
    mask_of(&app, APPLE).await;
    hashes(&app.data_dir, &mut after);

    assert_eq!(before, after);
}

/// The test runs on one thread, so a model that ran on it would let nothing else be answered.
#[tokio::test]
#[ignore = "needs the model"]
async fn other_requests_are_answered_while_a_mask_is_computed() {
    let app = signed_in().await;
    put_model(&app);
    let mask = mask_of(&app, APPLE);
    tokio::pin!(mask);

    let mut answered = 0;
    loop {
        tokio::select! {
            _ = &mut mask => break,
            _ = async {
                assert_eq!(cutout_available(&app).await, true);
                tokio::time::sleep(Duration::from_millis(10)).await;
            } => answered += 1,
        }
    }
    assert!(answered >= 5, "only {answered} requests were answered");
}
