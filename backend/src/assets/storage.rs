//! Where the files of assets are, and how they are written and deleted, see `database.md § Files`.
//! Paths are built from ids only.

use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

use tokio::fs;
use tokio::io::AsyncWriteExt;

use crate::db;

/// The original bytes of an asset.
pub(super) fn file_path(data_dir: &Path, user_id: &str, asset_id: &str) -> PathBuf {
    data_dir.join("assets").join(user_id).join(asset_id)
}

pub(super) fn thumbnail_path(data_dir: &Path, user_id: &str, asset_id: &str) -> PathBuf {
    file_path(data_dir, user_id, asset_id).with_added_extension("thumb")
}

/// Writes both files of an asset. Do this before inserting its row.
pub(super) async fn write(
    data_dir: &Path,
    user_id: &str,
    asset_id: &str,
    original: &[u8],
    thumbnail: &[u8],
) -> io::Result<()> {
    let written = async {
        write_file(&file_path(data_dir, user_id, asset_id), original).await?;
        write_file(&thumbnail_path(data_dir, user_id, asset_id), thumbnail).await
    }
    .await;
    if written.is_err() {
        delete(data_dir, user_id, asset_id).await;
    }
    written
}

/// Removes both files of an asset. Do this after deleting its row, or when the insert failed.
/// A failure is only logged: without a row, a file is never served.
pub(super) async fn delete(data_dir: &Path, user_id: &str, asset_id: &str) {
    for path in [
        file_path(data_dir, user_id, asset_id),
        thumbnail_path(data_dir, user_id, asset_id),
    ] {
        remove_file(&path).await;
    }
}

/// Writes to a `.tmp` file first, so the file at `path` is never half written. Two writes of the
/// same file at once do not share it.
pub(crate) async fn write_file(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).await?;
    }
    let temporary = path.with_added_extension(format!("{}.tmp", db::new_id()));
    let written = async {
        let mut file = fs::File::create(&temporary).await?;
        file.write_all(bytes).await?;
        file.sync_all().await?;
        drop(file);
        fs::rename(&temporary, path).await
    }
    .await;
    if written.is_err() {
        remove_file(&temporary).await;
    }
    written
}

pub(crate) async fn remove_file(path: &Path) {
    if let Err(error) = fs::remove_file(path).await
        && error.kind() != ErrorKind::NotFound
    {
        tracing::warn!(%error, path = %path.display(), "cannot delete a file");
    }
}
