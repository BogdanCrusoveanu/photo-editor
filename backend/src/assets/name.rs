//! The name of a photo, and the form of it that is searched.

use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

pub(crate) const MAX_NAME_CHARS: usize = 120;

/// The name in lower case without accents. Used to store a name and to search for one.
pub fn name_key(name: &str) -> String {
    // Lower case first: it can itself produce a combining mark, as for `İ`.
    name.to_lowercase()
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect()
}

/// A name the user typed to rename an asset, trimmed. Unlike on upload, a long one is refused.
pub(crate) fn check(name: &str) -> Result<&str, &'static str> {
    let name = name.trim();
    match name.chars().count() {
        0 => Err("Enter a name."),
        1..=MAX_NAME_CHARS => Ok(name),
        _ => Err("Use at most 120 characters."),
    }
}

/// The name of a new asset: the one sent, or else the file name without its ending.
pub(super) fn choose(sent: Option<&str>, file_name: Option<&str>) -> String {
    sent.map(shortened)
        .filter(|name| !name.is_empty())
        .or_else(|| file_name.map(|name| shortened(stem(name))))
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "Photo".to_owned())
}

/// The file name without its folders and ending. A name such as `.png` is all ending, and stays.
fn stem(file_name: &str) -> &str {
    let name = file_name.rsplit(['/', '\\']).next().unwrap_or_default();
    match name.rsplit_once('.') {
        Some((stem, _)) if !stem.is_empty() => stem,
        _ => name,
    }
}

fn shortened(name: &str) -> String {
    let cut: String = name.trim().chars().take(MAX_NAME_CHARS).collect();
    cut.trim_end().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_ignore_capitals_and_accents() {
        assert_eq!(name_key("Floare Roșie"), "floare rosie");
        assert_eq!(name_key("ȚARĂ, Âî"), "tara, ai");
        assert_eq!(name_key("İstanbul"), "istanbul");
    }

    #[test]
    fn names() {
        assert_eq!(choose(Some("  Sea  "), Some("a.png")), "Sea");
        assert_eq!(
            choose(Some(" "), Some("holiday.final.jpg")),
            "holiday.final"
        );
        assert_eq!(choose(None, Some(r"C:\photos\cat.webp")), "cat");
        assert_eq!(choose(None, Some(".png")), ".png");
        assert_eq!(choose(None, Some("  .png")), "Photo");
        assert_eq!(choose(None, None), "Photo");
        assert_eq!(choose(Some(&"ș".repeat(200)), None), "ș".repeat(120));
    }
}
