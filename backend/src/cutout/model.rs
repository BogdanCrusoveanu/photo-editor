//! ONNX Runtime and the ISNet model. Slow: call it from `spawn_blocking`.

use std::num::NonZeroUsize;
use std::path::Path;
use std::sync::OnceLock;

use ndarray::Array4;
use ort::environment::Environment;
use ort::ep;
use ort::session::Session;
use ort::value::Tensor;

use super::picture::Found;
use crate::error::ApiError;

/// ONNX Runtime allows one environment in a process, and ort holds only a weak reference to it, so
/// it is kept here for as long as the process runs.
fn environment() -> Result<&'static Environment, String> {
    static ENVIRONMENT: OnceLock<Result<Environment, String>> = OnceLock::new();
    ENVIRONMENT
        .get_or_init(|| ort::init().build().map_err(|error| error.to_string()))
        .as_ref()
        .map_err(Clone::clone)
}

pub(super) fn load(path: &Path, threads: NonZeroUsize) -> Result<Session, String> {
    let session = Session::builder(environment()?)
        .map_err(|error| error.to_string())?
        .with_intra_threads(threads.get())
        .map_err(|error| error.to_string())?
        // The arena keeps what a run used, which is over a gigabyte, for the next one.
        .with_execution_providers([ep::CPU::default().with_arena_allocator(false).build()])
        .map_err(|error| error.to_string())?
        .commit_from_file(path)
        .map_err(|error| error.to_string())?;
    if session.inputs().is_empty() || session.outputs().is_empty() {
        return Err("the model has no input or no output".to_owned());
    }
    Ok(session)
}

/// Channel 0 of the first output.
pub(super) fn run(session: &mut Session, input: Array4<f32>) -> Result<Found, ApiError> {
    let name = session.inputs()[0].name().to_owned();
    let input = Tensor::from_array(input).map_err(ApiError::internal)?;
    let outputs = session
        .run(ort::inputs![name => input])
        .map_err(ApiError::internal)?;
    let (shape, data) = outputs[0]
        .try_extract_tensor::<f32>()
        .map_err(ApiError::internal)?;

    first_channel(shape, data)
}

/// The first picture of an output in the order batch, channel, height, width.
fn first_channel(shape: &[i64], data: &[f32]) -> Result<Found, ApiError> {
    let unexpected = || ApiError::internal(format!("unexpected output shape {shape:?}"));
    let &[batch, channels, height, width] = shape else {
        return Err(unexpected());
    };
    if batch < 1 || channels < 1 || height < 1 || width < 1 {
        return Err(unexpected());
    }
    let width = u32::try_from(width).map_err(|_| unexpected())?;
    let height = u32::try_from(height).map_err(|_| unexpected())?;
    let values = (width as usize)
        .checked_mul(height as usize)
        .and_then(|length| data.get(..length))
        .ok_or_else(unexpected)?;
    Ok(Found {
        width,
        height,
        values: values.to_vec(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_first_channel() {
        let data = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0];
        let found = first_channel(&[1, 3, 1, 2], &data).unwrap();
        assert_eq!((found.width, found.height), (2, 1));
        assert_eq!(found.values, [1.0, 2.0]);
    }

    #[test]
    fn refuses_shapes_that_do_not_fit() {
        for shape in [
            &[1, 1, 2][..],
            &[0, 1, 1, 1],
            &[1, 0, 1, 1],
            &[1, 1, -1, 1],
            &[1, 1, 1, 0],
            &[1, 1, 1, i64::from(u32::MAX) + 2],
            &[1, 1, 3, 3],
        ] {
            assert!(first_channel(shape, &[0.0; 4]).is_err(), "{shape:?}");
        }
    }
}
