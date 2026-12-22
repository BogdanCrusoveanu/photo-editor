//! Lists sorted newest first and read one page at a time. The cursor holds the time and id of the
//! last row of a page, and the next page holds the rows that sort after it.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;

use crate::error::ApiError;

const DEFAULT_LIMIT: u32 = 50;
const MAX_LIMIT: u32 = 100;

pub(crate) struct Page {
    /// Rows with `(time, id)` below these belong to the page or to a later one.
    pub after_time: i64,
    pub after_id: String,
    limit: u32,
}

impl Page {
    pub fn new(cursor: Option<&str>, limit: Option<u32>) -> Result<Self, ApiError> {
        let limit = limit.unwrap_or(DEFAULT_LIMIT);
        if !(1..=MAX_LIMIT).contains(&limit) {
            return Err(ApiError::BadRequest(
                "Use a limit from 1 to 100.".to_owned(),
            ));
        }
        // Without a cursor, every row comes after it.
        let (after_time, after_id) = match cursor {
            Some(cursor) => read_cursor(cursor)
                .ok_or_else(|| ApiError::BadRequest("The cursor is not valid.".to_owned()))?,
            None => (i64::MAX, String::new()),
        };
        Ok(Self {
            after_time,
            after_id,
            limit,
        })
    }

    /// How many rows to ask for: one more than the page holds shows whether there is a next one.
    pub fn fetch_limit(&self) -> i64 {
        i64::from(self.limit) + 1
    }

    /// Cuts the fetched rows to the page, and gives the cursor of the next one, if there is one.
    /// `key` gives the time and id a row is sorted by.
    pub fn cut<T>(&self, rows: &mut Vec<T>, key: impl Fn(&T) -> (i64, &str)) -> Option<String> {
        let limit = self.limit as usize;
        let more = rows.len() > limit;
        rows.truncate(limit);
        rows.last().filter(|_| more).map(|last| {
            let (time, id) = key(last);
            URL_SAFE_NO_PAD.encode(format!("{time}:{id}"))
        })
    }
}

fn read_cursor(cursor: &str) -> Option<(i64, String)> {
    let text = String::from_utf8(URL_SAFE_NO_PAD.decode(cursor).ok()?).ok()?;
    let (time, id) = text.split_once(':')?;
    Some((time.parse().ok()?, id.to_owned()))
}
