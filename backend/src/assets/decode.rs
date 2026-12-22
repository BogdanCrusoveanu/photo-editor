//! Checks an uploaded image and makes its thumbnail. Slow: call it from `spawn_blocking`.

use std::io::Cursor;

use image::codecs::webp::WebPEncoder;
use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder, ImageError, ImageFormat, ImageReader, Limits};

use crate::error::ApiError;

const MAX_SIDE: u32 = 12_000;
const MAX_PIXELS: u64 = 50_000_000;
const THUMBNAIL_SIDE: u32 = 400;

#[derive(Debug)]
pub(super) struct Decoded {
    pub mime: &'static str,
    /// As the image is shown, that is after applying the EXIF orientation.
    pub width: u32,
    pub height: u32,
    /// Lossless WebP.
    pub thumbnail: Vec<u8>,
}

/// The type comes from the bytes. The size is checked before any pixel is decoded, so a small file
/// cannot expand to gigabytes.
pub(super) fn decode(bytes: &[u8]) -> Result<Decoded, ApiError> {
    let format = image::guess_format(bytes).map_err(|_| ApiError::UnsupportedImage)?;
    let mime = match format {
        ImageFormat::Jpeg => "image/jpeg",
        ImageFormat::Png => "image/png",
        ImageFormat::WebP => "image/webp",
        _ => return Err(ApiError::UnsupportedImage),
    };

    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(rejected)?;

    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err(ApiError::ImageTooLarge);
    }
    // Broken EXIF data is no reason to refuse a photo.
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let image = DynamicImage::from_decoder(decoder).map_err(rejected)?;

    let (width, height) = match orientation {
        Orientation::Rotate90
        | Orientation::Rotate270
        | Orientation::Rotate90FlipH
        | Orientation::Rotate270FlipH => (height, width),
        _ => (width, height),
    };
    Ok(Decoded {
        mime,
        width,
        height,
        thumbnail: thumbnail(image, orientation)?,
    })
}

fn thumbnail(image: DynamicImage, orientation: Orientation) -> Result<Vec<u8>, ApiError> {
    // `thumbnail` would also scale a small image up.
    let mut small = if image.width().max(image.height()) > THUMBNAIL_SIDE {
        image.thumbnail(THUMBNAIL_SIDE, THUMBNAIL_SIDE)
    } else {
        image
    };
    // Turning the small copy costs less, and its longest side is the same.
    small.apply_orientation(orientation);
    // The encoder takes 8-bit images only.
    let small = if small.color().has_alpha() {
        DynamicImage::ImageRgba8(small.into_rgba8())
    } else {
        DynamicImage::ImageRgb8(small.into_rgb8())
    };

    let mut webp = Vec::new();
    small
        .write_with_encoder(WebPEncoder::new_lossless(&mut webp))
        .map_err(ApiError::internal)?;
    Ok(webp)
}

/// Why the decoder refused the file.
fn rejected(error: ImageError) -> ApiError {
    match error {
        ImageError::Limits(_) => ApiError::ImageTooLarge,
        _ => ApiError::UnsupportedImage,
    }
}
