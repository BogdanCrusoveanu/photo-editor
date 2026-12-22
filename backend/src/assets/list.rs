//! `GET /api/assets`: newest first, one page at a time, optionally of one kind or found by name.

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::assets::name::name_key;
use crate::assets::{Asset, AssetKind};
use crate::auth::AuthUser;
use crate::error::{ApiError, ApiQuery};
use crate::page::Page;
use crate::state::AppState;

const MAX_WORDS: usize = 5;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AssetPage {
    pub items: Vec<Asset>,
    /// Sent back as `cursor` to get the next page. `null` on the last one.
    pub next_cursor: Option<String>,
}

#[derive(Deserialize)]
pub(super) struct Filter {
    kind: Option<AssetKind>,
    q: Option<String>,
    cursor: Option<String>,
    limit: Option<u32>,
}

pub(super) async fn list(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    ApiQuery(filter): ApiQuery<Filter>,
) -> Result<Json<AssetPage>, ApiError> {
    let page = Page::new(filter.cursor.as_deref(), filter.limit)?;
    let words = words(filter.q.as_deref().unwrap_or_default())?;
    let fetch_limit = page.fetch_limit();

    // `instr` takes the words as they are, so `%` and `_` mean nothing special.
    let mut items = sqlx::query_as!(
        Asset,
        r#"SELECT id, kind AS "kind: AssetKind", name, mime, byte_size, width, height,
                  source_asset_id, created_at
           FROM assets
           WHERE user_id = $1
             AND ($2 IS NULL OR kind = $2)
             AND (created_at, id) < ($3, $4)
             AND NOT EXISTS (SELECT 1 FROM json_each($5) WHERE instr(assets.name_key, value) = 0)
           ORDER BY created_at DESC, id DESC
           LIMIT $6"#,
        user.id,
        filter.kind,
        page.after_time,
        page.after_id,
        words,
        fetch_limit,
    )
    .fetch_all(&state.db)
    .await
    .map_err(ApiError::internal)?;

    let next_cursor = page.cut(&mut items, |asset| (asset.created_at, &asset.id));
    Ok(Json(AssetPage { items, next_cursor }))
}

/// The first words of a search, in the form of `name_key`, as a JSON array.
fn words(search: &str) -> Result<String, ApiError> {
    let key = name_key(search);
    let words: Vec<&str> = key.split_whitespace().take(MAX_WORDS).collect();
    serde_json::to_string(&words).map_err(ApiError::internal)
}
