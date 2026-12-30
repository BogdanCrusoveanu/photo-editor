//! Turns an image into the input of the model, and its output into a mask. The steps are those
//! rembg uses for this model.

use std::io::Cursor;

use image::imageops::{self, FilterType};
use image::{DynamicImage, GrayImage, ImageFormat, Rgb, RgbImage};
use ndarray::Array4;

use crate::assets::decode::{self, Opened};
use crate::error::ApiError;

/// The limits for masks, see `api.md § Limits`.
const MAX_SIDE: u32 = 2048;
const MAX_PIXELS: u64 = 2048 * 2048;
/// The model takes square images of this size.
const INPUT_SIDE: u32 = 1024;

pub(super) struct Picture {
    /// Batch, channel, height, width.
    pub input: Array4<f32>,
    /// Of the image as it is shown, that is after applying the EXIF orientation.
    pub width: u32,
    pub height: u32,
}

/// What the model found: one value per pixel of its own size, row by row, in no fixed range.
pub(super) struct Found {
    pub width: u32,
    pub height: u32,
    pub values: Vec<f32>,
}

pub(super) fn read(bytes: &[u8]) -> Result<Picture, ApiError> {
    let Opened {
        mut image,
        orientation,
        ..
    } = decode::open(bytes, MAX_SIDE, MAX_PIXELS)?;
    image.apply_orientation(orientation);
    let rgb = on_white(image);
    let (width, height) = rgb.dimensions();

    let small = imageops::resize(&rgb, INPUT_SIDE, INPUT_SIDE, FilterType::Lanczos3);
    let largest = small.as_raw().iter().copied().max().unwrap_or_default();
    let largest = f32::from(largest).max(1e-6);
    let side = INPUT_SIDE as usize;
    let input = Array4::from_shape_fn((1, 3, side, side), |(_, channel, y, x)| {
        f32::from(small.get_pixel(x as u32, y as u32)[channel]) / largest - 0.5
    });
    Ok(Picture {
        input,
        width,
        height,
    })
}

/// The colour of a transparent pixel is anything, often black, so it is put on white.
fn on_white(image: DynamicImage) -> RgbImage {
    if !image.color().has_alpha() {
        return image.into_rgb8();
    }
    let image = image.into_rgba8();
    RgbImage::from_fn(image.width(), image.height(), |x, y| {
        let [red, green, blue, alpha] = image.get_pixel(x, y).0;
        let alpha = u32::from(alpha);
        Rgb([red, green, blue]
            .map(|value| ((u32::from(value) * alpha + 255 * (255 - alpha) + 127) / 255) as u8))
    })
}

/// Stretches the values to 0..255 and scales them to the size of the image.
pub(super) fn mask_png(found: &Found, width: u32, height: u32) -> Result<Vec<u8>, ApiError> {
    let (lowest, highest) = found
        .values
        .iter()
        .fold((f32::INFINITY, f32::NEG_INFINITY), |(low, high), &value| {
            (low.min(value), high.max(value))
        });
    let range = highest - lowest;

    let mask = if range > 0.0 {
        let grey = found
            .values
            .iter()
            .map(|value| ((value - lowest) / range * 255.0) as u8)
            .collect();
        let small = GrayImage::from_raw(found.width, found.height, grey)
            .ok_or_else(|| ApiError::internal("the mask does not have its own size"))?;
        imageops::resize(&small, width, height, FilterType::Lanczos3)
    } else {
        // Every pixel is the same, so nothing stands out.
        GrayImage::new(width, height)
    };

    let mut png = Cursor::new(Vec::new());
    mask.write_to(&mut png, ImageFormat::Png)
        .map_err(ApiError::internal)?;
    Ok(png.into_inner())
}

#[cfg(test)]
mod tests {
    use image::{Luma, Rgba, RgbaImage};

    use super::*;

    fn png(image: impl Into<DynamicImage>) -> Vec<u8> {
        let mut bytes = Cursor::new(Vec::new());
        image.into().write_to(&mut bytes, ImageFormat::Png).unwrap();
        bytes.into_inner()
    }

    fn grey(bytes: &[u8]) -> GrayImage {
        match image::load_from_memory(bytes).unwrap() {
            DynamicImage::ImageLuma8(image) => image,
            other => panic!("not an 8-bit grey image: {:?}", other.color()),
        }
    }

    #[test]
    fn input_is_scaled_by_the_largest_value() {
        let picture = read(&png(RgbImage::from_pixel(30, 20, Rgb([200, 100, 0])))).unwrap();
        assert_eq!((picture.width, picture.height), (30, 20));
        assert_eq!(picture.input.shape(), [1, 3, 1024, 1024]);
        for (channel, expected) in [0.5, 0.0, -0.5].into_iter().enumerate() {
            assert!((picture.input[[0, channel, 512, 512]] - expected).abs() < 1e-6);
        }
    }

    #[test]
    fn a_black_image_does_not_divide_by_zero() {
        let picture = read(&png(RgbImage::new(16, 16))).unwrap();
        assert!(picture.input.iter().all(|&value| value == -0.5));
    }

    #[test]
    fn transparent_pixels_are_white() {
        let picture = read(&png(RgbaImage::from_pixel(16, 16, Rgba([0, 0, 0, 0])))).unwrap();
        assert!(picture.input.iter().all(|&value| value == 0.5));
    }

    #[test]
    fn refuses_what_is_not_a_small_image() {
        let too_wide = read(&png(RgbImage::new(MAX_SIDE + 1, 1)));
        assert!(matches!(too_wide, Err(ApiError::ImageTooLarge)));
        assert!(matches!(read(b"GIF89a"), Err(ApiError::UnsupportedImage)));
        assert!(matches!(read(b""), Err(ApiError::UnsupportedImage)));
    }

    #[test]
    fn mask_is_stretched_and_has_the_size_of_the_image() {
        let found = Found {
            width: 2,
            height: 1,
            values: vec![0.25, 0.75],
        };
        let mask = grey(&mask_png(&found, 80, 30).unwrap());
        assert_eq!(mask.dimensions(), (80, 30));
        assert_eq!(mask.get_pixel(0, 0), &Luma([0]));
        assert_eq!(mask.get_pixel(79, 29), &Luma([255]));
    }

    #[test]
    fn equal_values_give_an_empty_mask() {
        let found = Found {
            width: 2,
            height: 2,
            values: vec![0.9; 4],
        };
        let mask = grey(&mask_png(&found, 5, 7).unwrap());
        assert_eq!(mask.dimensions(), (5, 7));
        assert!(mask.pixels().all(|pixel| pixel.0 == [0]));
    }
}
