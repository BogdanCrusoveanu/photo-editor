//! What a font file is, told by its bytes and never by its name.

use ttf_parser::{Face, Tag, name_id};

use crate::error::ApiError;

/// The thicknesses that a design can ask for, see `document-model.md`.
const WEIGHTS: (u16, u16) = (100, 900);
const MAX_FAMILY_CHARS: usize = 120;
/// Windows English, which most programs show.
const ENGLISH: u16 = 0x0409;

const UNSUPPORTED: &str = "This is not a font file that can be used. Use a TTF or OTF file.";
const WRAPPED: &str = "Use the TTF or OTF file of this font.";
const UNNAMED: &str = "This font has no name. Use another file.";
const NO_LETTERS: &str = "This font has no letters. Use another file.";

#[derive(Debug, PartialEq, Eq)]
pub(super) struct Info {
    pub family: String,
    /// Equal to `weight_max` for a fixed font.
    pub weight_min: u16,
    pub weight_max: u16,
    pub italic: bool,
    pub mime: &'static str,
}

pub(super) fn read(bytes: &[u8]) -> Result<Info, ApiError> {
    let refused = ApiError::UnsupportedFont;
    let mime = match bytes.get(..4) {
        Some([0, 1, 0, 0] | b"true") => "font/ttf",
        Some(b"OTTO") => "font/otf",
        // Collections and web fonts.
        Some(b"ttcf" | b"wOFF" | b"wOF2") => return Err(refused(WRAPPED)),
        _ => return Err(refused(UNSUPPORTED)),
    };
    let face = Face::parse(bytes, 0).map_err(|_| refused(UNSUPPORTED))?;
    let family = family(&face).ok_or(refused(UNNAMED))?;
    if !has_letters(&face) {
        return Err(refused(NO_LETTERS));
    }

    let clamp = |weight: u16| weight.clamp(WEIGHTS.0, WEIGHTS.1);
    let axis = face
        .variation_axes()
        .into_iter()
        .find(|axis| axis.tag == Tag::from_bytes(b"wght"));
    let (weight_min, weight_max) = match axis {
        // A cast of a float saturates.
        Some(axis) => (
            clamp(axis.min_value.round() as u16),
            clamp(axis.max_value.round() as u16),
        ),
        None => {
            let weight = clamp(face.weight().to_number());
            (weight, weight)
        }
    };

    Ok(Info {
        family,
        weight_min,
        weight_max: weight_max.max(weight_min),
        italic: face.is_italic(),
        mime,
    })
}

/// The typographic family, which all styles of it share, otherwise the plain one.
fn family(face: &Face) -> Option<String> {
    [name_id::TYPOGRAPHIC_FAMILY, name_id::FAMILY]
        .into_iter()
        .find_map(|id| {
            let mut names: Vec<_> = face
                .names()
                .into_iter()
                .filter(|name| name.name_id == id)
                .collect();
            names.sort_by_key(|name| name.language_id != ENGLISH);
            names.into_iter().find_map(|name| tidy(&name.to_string()?))
        })
}

/// Without control characters and outer spaces, and not too long. `None` when nothing is left.
fn tidy(name: &str) -> Option<String> {
    let clean: String = name.chars().filter(|c| !c.is_control()).collect();
    let cut: String = clean.trim().chars().take(MAX_FAMILY_CHARS).collect();
    let cut = cut.trim_end();
    (!cut.is_empty()).then(|| cut.to_owned())
}

/// Whether there is a glyph for a letter of any script.
fn has_letters(face: &Face) -> bool {
    let Some(cmap) = face.tables().cmap else {
        return false;
    };
    cmap.subtables
        .into_iter()
        .filter(|subtable| subtable.is_unicode())
        .any(|subtable| {
            let mut found = false;
            subtable.codepoints(|code| {
                found = found
                    || (char::from_u32(code).is_some_and(char::is_alphabetic)
                        && subtable.glyph_index(code).is_some_and(|glyph| glyph.0 != 0));
            });
            found
        })
}
