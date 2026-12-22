//! The thumbnail of a design: what is stored is made here, never the bytes as sent.

use std::io::Cursor;
use std::path::{Path, PathBuf};

use image::{DynamicImage, ImageError, ImageFormat, ImageReader, Limits};

use crate::error::ApiError;

const SIDE: u32 = 512;
/// The most that is decoded. A small file can claim far more.
const MAX_SENT_SIDE: u32 = 4096;

pub(super) fn path(data_dir: &Path, user_id: &str, design_id: &str) -> PathBuf {
    data_dir.join("thumbs").join(user_id).join(design_id)
}

/// A PNG of at most 512 px per side. Slow: call it from `spawn_blocking`.
pub(super) fn make(bytes: &[u8]) -> Result<Vec<u8>, ApiError> {
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SENT_SIDE);
    limits.max_image_height = Some(MAX_SENT_SIDE);
    let mut reader = ImageReader::with_format(Cursor::new(bytes), ImageFormat::Png);
    reader.limits(limits);
    let image = reader.decode().map_err(|error| match error {
        ImageError::Limits(_) => ApiError::ImageTooLarge,
        _ => ApiError::UnsupportedImage,
    })?;

    // `thumbnail` would also scale a small image up.
    let small = if image.width().max(image.height()) > SIDE {
        image.thumbnail(SIDE, SIDE)
    } else {
        image
    };
    let small = if small.color().has_alpha() {
        DynamicImage::ImageRgba8(small.into_rgba8())
    } else {
        DynamicImage::ImageRgb8(small.into_rgb8())
    };
    let mut png = Cursor::new(Vec::new());
    small
        .write_to(&mut png, ImageFormat::Png)
        .map_err(ApiError::internal)?;
    Ok(png.into_inner())
}
