//! What the server checks of a design document. TypeScript owns its shape, see
//! `document-model.md`, so it is read as plain JSON.

use std::collections::BTreeSet;

use serde_json::Value;

use crate::error::ApiError;

const VERSION: i64 = 1;
const MAX_BYTES: usize = 2 * 1024 * 1024;
const MAX_ITEMS: usize = 500;
const MIN_SIDE: i64 = 16;
const MAX_SIDE: i64 = 8000;

#[derive(Debug)]
pub(super) struct Checked {
    /// The document as it is stored.
    pub json: String,
    pub version: i64,
    pub width: i64,
    pub height: i64,
    /// The photos in it as a JSON array, each once.
    pub asset_ids: String,
}

pub(super) fn check(doc: &Value) -> Result<Checked, ApiError> {
    let json = serde_json::to_string(doc).map_err(ApiError::internal)?;
    if json.len() > MAX_BYTES {
        return Err(ApiError::FileTooLarge);
    }
    if doc["version"].as_i64() != Some(VERSION) {
        return Err(invalid("This design has a version that is not supported."));
    }
    let side = |name: &str| {
        doc[name]
            .as_i64()
            .filter(|side| (MIN_SIDE..=MAX_SIDE).contains(side))
            .ok_or_else(|| invalid("Use a width and height from 16 to 8000 pixels."))
    };
    let (width, height) = (side("width")?, side("height")?);

    let items = doc["items"]
        .as_array()
        .ok_or_else(|| invalid("The design has no list of items."))?;
    if items.len() > MAX_ITEMS {
        return Err(invalid("A design can hold at most 500 items."));
    }
    let mut asset_ids = BTreeSet::new();
    for item in items {
        // A photo item without content is an empty frame.
        if item["kind"] == "photo" && !item["content"].is_null() {
            let id = item["content"]["assetId"]
                .as_str()
                .ok_or_else(|| invalid("A photo in the design has no id."))?;
            asset_ids.insert(id);
        }
    }

    Ok(Checked {
        version: VERSION,
        width,
        height,
        asset_ids: serde_json::to_string(&asset_ids).map_err(ApiError::internal)?,
        json,
    })
}

pub(super) fn invalid(message: impl Into<String>) -> ApiError {
    ApiError::ValidationFailed([("doc".to_owned(), message.into())].into())
}
