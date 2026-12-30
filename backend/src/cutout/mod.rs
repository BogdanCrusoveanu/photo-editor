//! Background removal: the model finds the main subject of a photo, see `api.md § Cutout`.
//! Images and masks stay in memory: nothing is written to disk or logged.

mod model;
mod picture;
mod routes;

use std::num::NonZeroUsize;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use axum::body::Bytes;
use ort::session::Session;
use tokio::sync::{Mutex, Semaphore};

use self::picture::Picture;
use crate::error::ApiError;

pub use routes::routes;

/// Requests that may wait while the model works on another one.
const MAX_WAITING: usize = 4;

/// The model and the line of requests in front of it.
#[derive(Debug)]
pub struct Cutout {
    model: PathBuf,
    threads: NonZeroUsize,
    /// Loaded by the first request. The lock lets one run at a time.
    session: Arc<Mutex<Option<Session>>>,
    /// One for the request that runs, and the others for those that wait.
    places: Arc<Semaphore>,
    /// The model is in memory, so the file is no longer needed.
    loaded: Arc<AtomicBool>,
    /// The file did not load. Only a restart tries again.
    broken: Arc<AtomicBool>,
}

impl Cutout {
    /// Does not read the model, so the server starts quickly, and starts without one.
    pub(crate) fn new(data_dir: &Path, threads: NonZeroUsize) -> Self {
        Self {
            model: data_dir.join("models").join("isnet-general-use.onnx"),
            threads,
            session: Arc::default(),
            places: Arc::new(Semaphore::new(1 + MAX_WAITING)),
            loaded: Arc::default(),
            broken: Arc::default(),
        }
    }

    /// Whether a request can be expected to work. A file that was never loaded is taken to be good.
    pub fn available(&self) -> bool {
        !self.broken.load(Ordering::Relaxed)
            && (self.loaded.load(Ordering::Relaxed) || self.model.is_file())
    }

    /// The mask of an image, as a grey PNG of the same size. The image is checked and decoded
    /// before the model is loaded or waited for, and only the model runs one at a time.
    async fn mask(&self, image: Bytes, decoding: Arc<Semaphore>) -> Result<Vec<u8>, ApiError> {
        if !self.available() {
            tracing::warn!(model = %self.model.display(), "no usable model for background removal");
            return Err(ApiError::CutoutUnavailable);
        }
        let place = Arc::clone(&self.places)
            .try_acquire_owned()
            .map_err(|_| ApiError::CutoutBusy)?;
        // Includes the wait for a turn.
        let started = Instant::now();

        // The place goes from task to task. They run on even if the client goes away, and it is
        // taken until the last one has ended.
        let permit = decoding.acquire_owned().await.map_err(ApiError::internal)?;
        let (place, picture) = blocking(move || {
            let _permit = permit;
            Ok((place, picture::read(&image)?))
        })
        .await?;
        let Picture {
            input,
            width,
            height,
        } = picture;

        let mut session = Arc::clone(&self.session).lock_owned().await;
        // The request before this one may have found the file broken.
        if self.broken.load(Ordering::Relaxed) {
            return Err(ApiError::CutoutUnavailable);
        }
        let (path, threads) = (self.model.clone(), self.threads);
        let (loaded, broken) = (Arc::clone(&self.loaded), Arc::clone(&self.broken));
        let (place, found) = blocking(move || {
            let session = match &mut *session {
                Some(session) => session,
                empty => {
                    let new = model::load(&path, threads).map_err(|error| {
                        tracing::error!(%error, "the model for background removal does not load");
                        broken.store(true, Ordering::Relaxed);
                        ApiError::CutoutUnavailable
                    })?;
                    loaded.store(true, Ordering::Relaxed);
                    empty.insert(new)
                }
            };
            Ok((place, model::run(session, input)?))
        })
        .await?;

        let png = blocking(move || {
            let _place = place;
            picture::mask_png(&found, width, height)
        })
        .await?;
        tracing::info!(
            milliseconds = started.elapsed().as_millis(),
            "mask computed"
        );
        Ok(png)
    }
}

/// Runs slow work away from the threads that answer requests.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, ApiError> + Send + 'static,
) -> Result<T, ApiError> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(ApiError::internal)?
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[tokio::test]
    async fn one_runs_four_wait_and_the_next_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let cutout = Arc::new(Cutout::new(dir.path(), NonZeroUsize::MIN));
        fs::create_dir(dir.path().join("models")).unwrap();
        fs::write(&cutout.model, "not a model").unwrap();

        let mut image = std::io::Cursor::new(Vec::new());
        image::RgbImage::new(4, 4)
            .write_to(&mut image, image::ImageFormat::Png)
            .unwrap();
        let image = Bytes::from(image.into_inner());
        let decoding = Arc::new(Semaphore::new(2));

        // Stands for the run that is going on.
        let place = Arc::clone(&cutout.places).try_acquire_owned().unwrap();
        let running = Arc::clone(&cutout.session).lock_owned().await;
        let waiting: Vec<_> = (0..MAX_WAITING)
            .map(|_| {
                let cutout = Arc::clone(&cutout);
                let (image, decoding) = (image.clone(), Arc::clone(&decoding));
                tokio::spawn(async move { cutout.mask(image, decoding).await })
            })
            .collect();
        while cutout.places.available_permits() > 0 {
            tokio::task::yield_now().await;
        }

        let refused = cutout.mask(image, decoding).await;
        assert!(matches!(refused, Err(ApiError::CutoutBusy)), "{refused:?}");

        // All of them get an answer, and give their places back.
        drop((running, place));
        for request in waiting {
            let answer = request.await.unwrap();
            assert!(
                matches!(answer, Err(ApiError::CutoutUnavailable)),
                "{answer:?}"
            );
        }
        assert_eq!(cutout.places.available_permits(), 1 + MAX_WAITING);
        assert!(!cutout.available());
    }
}
