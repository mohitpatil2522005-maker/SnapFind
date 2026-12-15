//! Filesystem watcher for OS-native screenshots (Win+PrtScn, Snipping Tool
//! save, macOS Cmd+Shift+3/4, …).
//!
//! NOTE: this path cannot intercept the OS save itself — the file lands in
//! the watched folder first and we detect it afterwards. These are the
//! suggestions offered *after* the fact (one-click rename); the true
//! "name before save" flow lives in `smart.rs`.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, channel};
use std::time::Duration;

use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::capture::suggest::generate_suggestions;
use crate::capture::{AnalysisStatus, CaptureRequest, CaptureState, emit_if_active};
use crate::db::DbState;
use crate::db::models::ImageRecord;
use crate::db::queries::{enqueue_ocr, ensure_device, insert_image, now_ms};
use crate::error::AppError;
use crate::utils::exif::{created_at_ms, extract_metadata};
use crate::utils::hash::sha256_file;
use crate::utils::image::probe;
use crate::utils::{classify_source, is_supported_image, mime_type};

/// How long to wait after the last filesystem event before processing a batch,
/// letting the OS finish writing the file.
const DEBOUNCE_MS: u64 = 500;
const MAX_PENDING_EVENTS: usize = 256;

/// Start the watcher on a background thread. No-ops when watch mode is
/// disabled or no folders can be determined. Never panics the app: the thread
/// body is wrapped in `catch_unwind`.
pub fn start_watcher(app: AppHandle, db: DbState, state: CaptureState) {
    let settings = state.settings();
    if !settings.enabled || !settings.watch_enabled {
        tracing::info!("watch disabled; not starting filesystem watcher");
        return;
    }
    let folders = resolve_watched_folders(&app, &settings.watched_folders);
    if folders.is_empty() {
        tracing::warn!("no watched folders available; not starting filesystem watcher");
        return;
    }
    let recursive = settings.watch_recursive;
    let excluded_paths: Vec<PathBuf> = settings.excluded_paths.iter().map(PathBuf::from).collect();

    std::thread::spawn(move || {
        if let Err(panic) = catch_unwind(AssertUnwindSafe(|| {
            run_watcher(
                app.clone(),
                db.clone(),
                state.clone(),
                folders,
                recursive,
                excluded_paths,
            )
        })) {
            tracing::error!("watcher thread panicked: {panic:?}");
        }
    });
}

fn resolve_watched_folders(app: &AppHandle, configured: &[String]) -> Vec<PathBuf> {
    if !configured.is_empty() {
        return configured.iter().map(PathBuf::from).collect();
    }
    // Default: the platform screenshot folder.
    let mut out = Vec::new();
    if let Ok(pictures) = app.path().picture_dir() {
        let screenshots = pictures.join("Screenshots");
        if screenshots.is_dir() {
            out.push(screenshots);
        } else if pictures.is_dir() {
            out.push(pictures);
        }
    }
    out
}

fn run_watcher(
    app: AppHandle,
    db: DbState,
    state: CaptureState,
    folders: Vec<PathBuf>,
    recursive: bool,
    excluded_paths: Vec<PathBuf>,
) {
    let excludes: Vec<PathBuf> = excluded_paths
        .iter()
        .map(|p| p.canonicalize().unwrap_or_else(|_| p.clone()))
        .collect();
    let (tx, rx) = channel::<notify::Result<Event>>();
    let mut watcher = match RecommendedWatcher::new(
        move |res: notify::Result<Event>| {
            let _ = tx.send(res);
        },
        Config::default(),
    ) {
        Ok(w) => w,
        Err(err) => {
            tracing::error!("failed to create filesystem watcher: {err}");
            return;
        }
    };

    let watch_mode = if recursive {
        RecursiveMode::Recursive
    } else {
        RecursiveMode::NonRecursive
    };
    for folder in &folders {
        if let Err(err) = watcher.watch(folder, watch_mode) {
            tracing::warn!("failed to watch {}: {err}", folder.display());
        }
    }
    tracing::info!(
        folders = ?folders.iter().map(|f| f.display().to_string()).collect::<Vec<_>>(),
        "filesystem watcher started"
    );

    // Register watches before the initial scan so files created during startup
    // are observed by either the scan or the queued native events.
    rescan_watched_folders(&app, &db, &state, &folders, recursive, &excludes);
    debounce_loop(rx, &app, &db, &state, &folders, recursive, &excludes);
}

fn debounce_loop(
    rx: Receiver<notify::Result<Event>>,
    app: &AppHandle,
    db: &DbState,
    state: &CaptureState,
    folders: &[PathBuf],
    recursive: bool,
    excludes: &[PathBuf],
) {
    loop {
        // Block for the first event, then drain any that queued up behind it.
        let first = match rx.recv() {
            Ok(res) => res,
            Err(_) => {
                tracing::debug!("watcher channel closed; stopping");
                return;
            }
        };
        let mut pending: Vec<PathBuf> = Vec::new();
        let mut rescan_required = false;
        collect_event_result(first, &mut pending, &mut rescan_required);
        if pending.len() >= MAX_PENDING_EVENTS {
            rescan_required = true;
        }
        while let Ok(res) = rx.try_recv() {
            collect_event_result(res, &mut pending, &mut rescan_required);
            if pending.len() >= MAX_PENDING_EVENTS {
                // A bounded batch may not include every path in a native event;
                // reconcile the watched roots after processing it.
                rescan_required = true;
                break;
            }
        }
        if !pending.is_empty() {
            // Debounce: let the file finish writing before touching it.
            std::thread::sleep(Duration::from_millis(DEBOUNCE_MS));
            handle_batch(app, db, state, pending, excludes);
        }
        if rescan_required {
            rescan_watched_folders(app, db, state, folders, recursive, excludes);
        }
    }
}

fn collect_event_result(
    result: notify::Result<Event>,
    pending: &mut Vec<PathBuf>,
    rescan_required: &mut bool,
) {
    match result {
        Ok(event) => {
            // Backends use `Other` for events that cannot be represented as a
            // specific create/modify operation, including rescan/overflow
            // notifications. Reconcile the roots rather than silently losing
            // changes from a full native event queue.
            if matches!(&event.kind, EventKind::Other) {
                *rescan_required = true;
            }
            collect_paths(&event, pending);
        }
        Err(err) => {
            tracing::warn!("filesystem watcher reported an error; reconciling roots: {err}");
            *rescan_required = true;
        }
    }
}

/// Reconcile watched folders after startup or a backend overflow. Honors
/// the recursive setting: direct files only, or a full walk when recursive
/// watching is on. `handle_new_file` performs the same path/hash
/// deduplication as native events.
fn rescan_watched_folders(
    app: &AppHandle,
    db: &DbState,
    state: &CaptureState,
    folders: &[PathBuf],
    recursive: bool,
    excludes: &[PathBuf],
) {
    let files = if recursive {
        recursive_files_in(folders)
    } else {
        direct_files_in(folders)
    };
    handle_batch(app, db, state, files, excludes);
}

/// All files under the watched roots, recursively (symlinks not followed).
fn recursive_files_in(folders: &[PathBuf]) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    for folder in folders {
        for entry in walkdir::WalkDir::new(folder).follow_links(false) {
            match entry {
                Ok(entry) if entry.path().is_file() => paths.push(entry.path().to_path_buf()),
                Ok(_) => {}
                Err(err) => {
                    tracing::warn!("cannot read an entry under {}: {err}", folder.display())
                }
            }
        }
    }
    paths
}

/// Whether `path` (already canonicalized by the caller) is at or under any
/// excluded path. Component-wise prefix match via `Path::starts_with`.
pub fn is_excluded(canonical_path: &Path, excludes: &[PathBuf]) -> bool {
    excludes
        .iter()
        .any(|excluded| canonical_path.starts_with(excluded))
}

fn direct_files_in(folders: &[PathBuf]) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    for folder in folders {
        let entries = match std::fs::read_dir(folder) {
            Ok(entries) => entries,
            Err(err) => {
                tracing::warn!(
                    "cannot reconcile watched folder {}: {err}",
                    folder.display()
                );
                continue;
            }
        };
        for entry in entries {
            match entry {
                Ok(entry) if entry.path().is_file() => paths.push(entry.path()),
                Ok(_) => {}
                Err(err) => tracing::warn!("cannot read an entry in {}: {err}", folder.display()),
            }
        }
    }
    paths
}

fn collect_paths(event: &Event, out: &mut Vec<PathBuf>) {
    let relevant = matches!(
        event.kind,
        EventKind::Create(_)
            | EventKind::Modify(notify::event::ModifyKind::Data(_))
            | EventKind::Modify(notify::event::ModifyKind::Name(_))
    );
    if relevant {
        out.extend(event.paths.iter().cloned());
    }
}

fn handle_batch(
    app: &AppHandle,
    db: &DbState,
    state: &CaptureState,
    paths: Vec<PathBuf>,
    excludes: &[PathBuf],
) {
    let mut seen = std::collections::HashSet::new();
    for path in paths {
        if !path.is_file() || !is_supported_image(&path) {
            continue;
        }
        let canon = path.canonicalize().unwrap_or_else(|_| path.clone());
        if is_excluded(&canon, excludes) {
            tracing::debug!("excluded from watching: {}", path.display());
            continue;
        }
        if !seen.insert(canon) {
            continue;
        }
        if let Err(err) = handle_new_file(app, db, state, &path) {
            tracing::warn!("failed to index new file {}: {err}", path.display());
        }
    }
}

/// Index a newly-arrived image and emit filename suggestions. The first
/// emission carries provisional (stem/date) suggestions with
/// `analysis_status: "pending"`; once the queued OCR completes,
/// `capture::on_ocr_completed` re-emits the same request id with
/// content-based suggestions (the frontend patches the toast in place).
fn handle_new_file(
    app: &AppHandle,
    db: &DbState,
    state: &CaptureState,
    path: &Path,
) -> Result<(), AppError> {
    // Online-only placeholders are never hashed/probed here: reading them
    // would download the file. Folder import indexes them by name instead
    // when the OneDrive setting is on (utils/file_state.rs).
    if crate::utils::file_state::is_cloud_placeholder(path) {
        tracing::debug!("cloud placeholder ignored by watcher: {}", path.display());
        return Ok(());
    }
    let display_path = path.to_string_lossy().into_owned();
    // Already indexed? Windows fires Create + Modify while a screenshot is
    // still being written, and each event used to hash a partial file, insert a
    // new row and raise another "Screenshot detected" toast. One path, one row.
    {
        let conn = db.lock()?;
        if crate::db::queries::image_id_for_path(&conn, &display_path)?.is_some() {
            tracing::debug!("already indexed, skipping duplicate event: {display_path}");
            return Ok(());
        }
    }

    // Hashing/probing run outside the DB lock so they don't block writers
    // during folder scans.
    let hash = sha256_file(path)?;
    let (width, height, size) = probe(path)?;
    let created = created_at_ms(path);
    let metadata = extract_metadata(path);

    let conn = db.lock()?;
    let device_id = ensure_device(
        &conn,
        &crate::capture::device_name(),
        crate::capture::platform_name(),
    )?;
    let id = Uuid::new_v4().to_string();

    let record = ImageRecord {
        id: id.clone(),
        device_id,
        file_hash: hash,
        file_path: display_path.clone(),
        thumbnail_path: None,
        width: width as i64,
        height: height as i64,
        mime_type: mime_type(path).to_string(),
        file_size: size as i64,
        created_at: created,
        modified_at: now_ms(),
        imported_at: now_ms(),
        source: classify_source(path).to_string(),
        folder: path
            .parent()
            .and_then(Path::file_name)
            .map(|f| f.to_string_lossy().into_owned()),
        metadata: Some(metadata.to_string()),
        is_deleted: false,
        deleted_at: None,
    };

    let added = insert_image(&conn, &record)?;
    // `insert_image` does not use the fresh uuid when the hash already belongs
    // to a soft-deleted row: it resurrects that row under its original id, and
    // the queue entries must follow it.
    let stored_id = if added {
        crate::db::queries::image_id_for_hash(&conn, &record.device_id, &record.file_hash)?
            .unwrap_or_else(|| id.clone())
    } else {
        id.clone()
    };
    if added {
        // Visual search embeds the file itself (no thumbnail exists yet); the
        // worker skips it while the visual-search toggle is off.
        if let Err(err) = crate::db::semantic::enqueue_embedding(
            &conn,
            &stored_id,
            crate::db::semantic_models::EmbeddingKind::Image,
        ) {
            tracing::warn!(image_id = %stored_id, "image embedding not queued: {err}");
        }
        enqueue_ocr(&conn, &stored_id, 10)?;
    }
    drop(conn);

    // Duplicate — already indexed, nothing new to suggest.
    if !added {
        tracing::debug!("duplicate image skipped: {}", path.display());
        return Ok(());
    }

    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let created = if created > 0 { created } else { now_ms() };
    let suggestions = generate_suggestions(&record.source, &stem, created, None);
    let request = CaptureRequest {
        id: stored_id,
        origin: "watch".into(),
        image_path: Some(record.file_path.clone()),
        temp_path: None,
        preview_data_url: None,
        width,
        height,
        created_at: created,
        source: record.source.clone(),
        suggestions,
        ocr_text: None,
        analysis_status: AnalysisStatus::Pending,
    };
    // Tracked so the OCR worker can upgrade the suggestions once it has text.
    state.track(request.clone());
    emit_if_active(app, state, &request);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{direct_files_in, is_excluded, recursive_files_in};
    use std::path::PathBuf;

    #[test]
    fn reconciliation_scans_only_direct_files_in_watched_roots() {
        let root = std::env::temp_dir().join(format!(
            "snapfind-watch-reconcile-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let nested = root.join("nested");
        std::fs::create_dir_all(&nested).unwrap();
        let direct_file = root.join("direct.png");
        let nested_file = nested.join("nested.png");
        std::fs::write(&direct_file, b"image").unwrap();
        std::fs::write(&nested_file, b"image").unwrap();

        let files = direct_files_in(std::slice::from_ref(&root));
        assert_eq!(files, vec![direct_file]);

        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recursive_scan_finds_nested_files_and_excludes_match_by_prefix() {
        let root = std::env::temp_dir().join(format!(
            "snapfind-watch-recursive-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let nested = root.join("nested");
        std::fs::create_dir_all(&nested).unwrap();
        let direct_file = root.join("direct.png");
        let nested_file = nested.join("nested.png");
        std::fs::write(&direct_file, b"image").unwrap();
        std::fs::write(&nested_file, b"image").unwrap();

        let mut all = recursive_files_in(std::slice::from_ref(&root));
        all.sort();
        let mut expected = vec![direct_file.clone(), nested_file.clone()];
        expected.sort();
        assert_eq!(all, expected);

        // Component-prefix exclusion: the nested dir itself and files under
        // it are excluded; siblings and partial-name matches are not.
        let excludes = vec![nested.clone()];
        assert!(is_excluded(&nested_file, &excludes));
        assert!(is_excluded(&nested, &excludes));
        assert!(!is_excluded(&direct_file, &excludes));
        assert!(!is_excluded(
            &root.join("nested-other.png"),
            &excludes
        ));
        assert!(!is_excluded(&direct_file, &[]));
        let _ = PathBuf::from("/unused"); // keep PathBuf import honest on all cfgs

        std::fs::remove_dir_all(root).unwrap();
    }
}
