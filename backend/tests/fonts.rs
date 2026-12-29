mod common;

use std::fs;

use axum::http::{StatusCode, header};
use axum_test::TestResponse;
use axum_test::multipart::{MultipartForm, Part};
use common::TestApp;
use serde_json::{Value, json};

/// A font made for one test: only the tables that are read. No browser would draw it.
struct TestFont {
    family: &'static str,
    typographic: Option<&'static str>,
    weight: u16,
    italic: bool,
    /// The range of a `wght` axis.
    axis: Option<(i32, i32)>,
    otf: bool,
    /// The one character it has a glyph for.
    glyph: u16,
}

impl Default for TestFont {
    fn default() -> Self {
        Self {
            family: "Test Sans",
            typographic: None,
            weight: 400,
            italic: false,
            axis: None,
            otf: false,
            glyph: u16::from(b'A'),
        }
    }
}

fn be(values: &[u16]) -> Vec<u8> {
    values
        .iter()
        .flat_map(|value| value.to_be_bytes())
        .collect()
}

impl TestFont {
    fn bytes(&self) -> Vec<u8> {
        let mut head = vec![0; 54];
        head[..4].copy_from_slice(&be(&[1, 0]));
        head[18..20].copy_from_slice(&be(&[1000])); // unitsPerEm
        head[44..46].copy_from_slice(&be(&[u16::from(self.italic) * 2])); // macStyle
        let mut hhea = vec![0; 36];
        hhea[..4].copy_from_slice(&be(&[1, 0]));
        hhea[34..36].copy_from_slice(&be(&[2])); // numberOfHMetrics
        let maxp = be(&[0, 0x5000, 2]);
        let mut os2 = vec![0; 96];
        os2[..2].copy_from_slice(&be(&[4]));
        os2[4..6].copy_from_slice(&be(&[self.weight]));
        os2[62..64].copy_from_slice(&be(&[u16::from(self.italic)])); // fsSelection

        let mut names = vec![(1, self.family)];
        names.extend(self.typographic.map(|name| (16, name)));
        let count = names.len() as u16;
        let mut name = be(&[0, count, 6 + 12 * count]);
        let mut strings = Vec::new();
        for (id, text) in names {
            let text = be(&text.encode_utf16().collect::<Vec<_>>());
            let (length, offset) = (text.len() as u16, strings.len() as u16);
            name.extend(be(&[3, 1, 0x0409, id, length, offset]));
            strings.extend(text);
        }
        name.extend(strings);

        // Format 4: the one character is glyph 1.
        let cmap = be(&[
            0,
            1,
            3,
            1,
            0,
            12, // header and record
            4,
            32,
            0,
            4,
            4,
            1,
            0, // format, length, language, segments
            self.glyph,
            0xFFFF,
            0,
            self.glyph,
            0xFFFF, // ends, pad, starts
            1u16.wrapping_sub(self.glyph),
            1,
            0,
            0, // deltas, range offsets
        ]);

        let mut tables: Vec<(&[u8; 4], Vec<u8>)> = vec![
            (b"OS/2", os2),
            (b"cmap", cmap),
            (b"head", head),
            (b"hhea", hhea),
            (b"maxp", maxp),
            (b"name", name),
        ];
        if let Some((min, max)) = self.axis {
            let mut fvar = be(&[1, 0, 16, 2, 1, 20, 0, 8]);
            fvar.extend(b"wght");
            for value in [min, min, max] {
                fvar.extend((value << 16).to_be_bytes());
            }
            fvar.extend(be(&[0, 256]));
            tables.push((b"fvar", fvar));
            tables.sort_by_key(|(tag, _)| **tag);
        }

        let mut font = if self.otf {
            b"OTTO".to_vec()
        } else {
            vec![0, 1, 0, 0]
        };
        font.extend(be(&[tables.len() as u16, 0, 0, 0]));
        let start = 12 + 16 * tables.len();
        let mut data = Vec::new();
        for (tag, table) in tables {
            font.extend(*tag);
            for value in [0, start + data.len(), table.len()] {
                font.extend((value as u32).to_be_bytes());
            }
            data.extend(&table);
            data.resize(data.len().next_multiple_of(4), 0);
        }
        font.extend(data);
        font
    }
}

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

async fn send(app: &TestApp, bytes: &[u8]) -> TestResponse {
    let part = Part::bytes(bytes.to_vec()).file_name("font.ttf");
    let form = MultipartForm::new().add_part("file", part);
    app.server.post("/api/fonts").multipart(form).await
}

async fn add(app: &TestApp, font: TestFont) -> Value {
    let response = send(app, &font.bytes()).await;
    response.assert_status(StatusCode::CREATED);
    response.json()
}

async fn list(app: &TestApp) -> Vec<Value> {
    let response = app.server.get("/api/fonts").await;
    response.assert_status_ok();
    response.json::<Value>()["items"]
        .as_array()
        .unwrap()
        .clone()
}

fn url(font: &Value) -> String {
    format!("/api/fonts/{}", font["id"].as_str().unwrap())
}

fn error(response: &TestResponse) -> (String, String) {
    let body = response.json::<Value>();
    let text = |key| body["error"][key].as_str().unwrap().to_owned();
    (text("code"), text("message"))
}

fn files(app: &TestApp, user: &str) -> usize {
    fs::read_dir(app.data_dir.join("fonts").join(user)).map_or(0, |folder| folder.count())
}

#[tokio::test]
async fn a_fixed_font_is_read_and_served_unchanged() {
    let (app, _) = signed_in().await;
    let bytes = TestFont {
        weight: 700,
        italic: true,
        ..Default::default()
    }
    .bytes();

    let response = send(&app, &bytes).await;
    response.assert_status(StatusCode::CREATED);
    let font = response.json::<Value>();
    assert_eq!(font["family"], "Test Sans");
    assert_eq!(
        (&font["weightMin"], &font["weightMax"]),
        (&json!(700), &json!(700))
    );
    assert_eq!(font["italic"], true);
    assert_eq!(font["byteSize"], bytes.len());
    assert_eq!(list(&app).await, std::slice::from_ref(&font));

    let path = format!("{}/file", url(&font));
    let file = app.server.get(&path).await;
    file.assert_status_ok();
    assert_eq!(file.as_bytes().as_ref(), bytes);
    file.assert_header(header::CONTENT_TYPE, "font/ttf");
    file.assert_header(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    file.assert_header(
        header::CACHE_CONTROL,
        "private, max-age=31536000, immutable",
    );
    let again = app
        .server
        .get(&path)
        .add_header(header::IF_NONE_MATCH, file.header(header::ETAG))
        .await;
    again.assert_status(StatusCode::NOT_MODIFIED);
}

#[tokio::test]
async fn a_variable_font_keeps_its_range_within_what_a_design_can_ask_for() {
    let (app, _) = signed_in().await;
    for (family, axis, range) in [
        ("Narrow", (300, 700), (300, 700)),
        ("Wide", (1, 1000), (100, 900)),
    ] {
        let font = add(
            &app,
            TestFont {
                family,
                axis: Some(axis),
                ..Default::default()
            },
        )
        .await;
        assert_eq!(font["weightMin"], range.0, "{family}");
        assert_eq!(font["weightMax"], range.1, "{family}");
    }
}

#[tokio::test]
async fn an_otf_is_accepted_and_the_typographic_family_is_preferred() {
    let (app, _) = signed_in().await;
    let font = add(
        &app,
        TestFont {
            family: "Test Sans Black",
            typographic: Some(" Test Sâns "),
            otf: true,
            ..Default::default()
        },
    )
    .await;
    assert_eq!(font["family"], "Test Sâns");
    let file = app.server.get(&format!("{}/file", url(&font))).await;
    file.assert_header(header::CONTENT_TYPE, "font/otf");
}

#[tokio::test]
async fn a_long_family_name_is_cut() {
    let (app, _) = signed_in().await;
    // The 120th character, the last one kept, is a space.
    let font = add(
        &app,
        TestFont {
            family: "a ".repeat(65).leak(),
            ..Default::default()
        },
    )
    .await;
    assert_eq!(font["family"], "a ".repeat(60).trim_end());
}

#[tokio::test]
async fn the_account_shows_the_room_that_fonts_take() {
    let (app, _) = signed_in().await;
    let font = add(&app, TestFont::default()).await;
    let me = app.server.get("/api/auth/me").await.json::<Value>();
    assert_eq!(me["storageUsed"], font["byteSize"]);
}

#[tokio::test]
async fn what_cannot_be_used_is_refused() {
    let (app, user) = signed_in().await;
    let no_letters = TestFont {
        glyph: u16::from(b'1'),
        ..Default::default()
    };
    let unnamed = TestFont {
        family: "  ",
        ..Default::default()
    };
    let cut_off = &TestFont::default().bytes()[..40];
    for bytes in [
        &b"just some text"[..],
        b"",
        cut_off,
        &no_letters.bytes(),
        &unnamed.bytes(),
    ] {
        let response = send(&app, bytes).await;
        response.assert_status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(error(&response).0, "UNSUPPORTED_FONT");
    }
    for start in [&b"ttcf"[..], b"wOFF", b"wOF2"] {
        let response = send(&app, &[start, &[0; 40]].concat()).await;
        response.assert_status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(error(&response).1, "Use the TTF or OTF file of this font.");
    }
    assert!(list(&app).await.is_empty());
    assert_eq!(files(&app, &user), 0);
}

#[tokio::test]
async fn a_file_over_10_mb_is_refused() {
    let (app, _) = signed_in().await;
    let limit = 10 * 1024 * 1024;
    let response = send(&app, &vec![0; limit + 1]).await;
    response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(error(&response).0, "FILE_TOO_LARGE");
    // At the limit the size is fine, and the content is looked at.
    let response = send(&app, &vec![0; limit]).await;
    response.assert_status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
}

#[tokio::test]
async fn the_same_style_again_replaces_the_file() {
    let (app, user) = signed_in().await;
    let first = add(&app, TestFont::default()).await;
    let second = add(&app, TestFont::default()).await;
    assert_ne!(first["id"], second["id"]);
    assert_eq!(list(&app).await, [second]);
    assert_eq!(files(&app, &user), 1);
    let old = app.server.get(&format!("{}/file", url(&first))).await;
    old.assert_status(StatusCode::NOT_FOUND);

    // Another weight or style is a file of its own.
    add(
        &app,
        TestFont {
            weight: 700,
            ..Default::default()
        },
    )
    .await;
    add(
        &app,
        TestFont {
            italic: true,
            ..Default::default()
        },
    )
    .await;
    assert_eq!(list(&app).await.len(), 3);
    assert_eq!(files(&app, &user), 3);
}

#[tokio::test]
async fn another_users_font_is_never_revealed() {
    let (app, user) = signed_in().await;
    let hers = add(&app, TestFont::default()).await;

    register(&app, "bob@example.com").await;
    assert!(list(&app).await.is_empty());
    let file = app.server.get(&format!("{}/file", url(&hers))).await;
    file.assert_status(StatusCode::NOT_FOUND);
    let removed = app.server.delete(&url(&hers)).await;
    removed.assert_status(StatusCode::NOT_FOUND);
    // The same font of his own leaves hers where it is.
    add(&app, TestFont::default()).await;
    assert_eq!(files(&app, &user), 1);

    let response = app.server.get("/api/fonts").clear_cookies().await;
    response.assert_status(StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn a_deleted_font_leaves_no_row_and_no_file() {
    let (app, user) = signed_in().await;
    let font = add(&app, TestFont::default()).await;
    let removed = app.server.delete(&url(&font)).await;
    removed.assert_status(StatusCode::NO_CONTENT);
    assert!(list(&app).await.is_empty());
    assert_eq!(files(&app, &user), 0);
}

#[tokio::test]
async fn fonts_count_towards_the_quota() {
    let app = TestApp::with(|config| config.user_quota_mb = 0).await;
    let user = register(&app, "ana@example.com").await;
    let response = send(&app, &TestFont::default().bytes()).await;
    response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(error(&response).0, "QUOTA_EXCEEDED");
    assert_eq!(files(&app, &user), 0);

    // A replaced file makes room for the new one.
    let app = TestApp::with(|config| config.user_quota_mb = 1).await;
    register(&app, "ana@example.com").await;
    add(&app, TestFont::default()).await;
    sqlx::query("UPDATE fonts SET byte_size = 1048576")
        .execute(&app.db)
        .await
        .unwrap();
    let other = TestFont {
        weight: 700,
        ..Default::default()
    };
    let response = send(&app, &other.bytes()).await;
    assert_eq!(error(&response).0, "QUOTA_EXCEEDED");
    add(&app, TestFont::default()).await;
}

#[tokio::test]
async fn a_user_has_at_most_100_font_files() {
    let (app, user) = signed_in().await;
    add(&app, TestFont::default()).await;
    for n in 0..99 {
        sqlx::query(
            "INSERT INTO fonts (id, user_id, family, weight_min, weight_max, italic, mime,
                                byte_size, created_at)
             VALUES ($1, $2, $1, 400, 400, 0, 'font/ttf', 1, 1)",
        )
        .bind(format!("other-{n}"))
        .bind(&user)
        .execute(&app.db)
        .await
        .unwrap();
    }
    let response = send(
        &app,
        &TestFont {
            weight: 700,
            ..Default::default()
        }
        .bytes(),
    )
    .await;
    response.assert_status(StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(error(&response).0, "QUOTA_EXCEEDED");
    // Replacing one is still possible.
    add(&app, TestFont::default()).await;
}
