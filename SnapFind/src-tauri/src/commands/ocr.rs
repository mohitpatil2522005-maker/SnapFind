//! Tauri commands for OCR queue control: status, start, pause, resume and
//! retry of failed jobs. See `src/tauri/commands.ts` for the typed frontend
//! wrappers.

use std::sync::Arc;
use std::sync::atomic::Ordering;

use tauri::{AppHandle, State};

use crate::capture::CaptureState;
use crate::db::DbState;
use crate::db::models::QueueStatus;
use crate::db::queries::queue_status;
use crate::error::AppError;
use crate::ocr::OcrControl;
use crate::ocr::orchestrator::start_worker;

/// Compute the queue status, overriding the worker flags from the shared
/// control state (the DB rows never track them).
fn status(db: &DbState, control: &Arc<OcrControl>) -> Result<QueueStatus, AppError> {
    let conn = db.lock()?;
    let mut status = queue_status(&conn)?;
    status.is_running = control.running.load(Ordering::SeqCst);
    status.is_paused = control.paused.load(Ordering::SeqCst);
    Ok(status)
}

/// Read the queue status.
///
/// Async on purpose. A sync Tauri command runs on the main thread — the
/// thread that paints the window — and this one blocks on the shared
/// `Mutex<Connection>`, the same mutex the OCR worker needs to claim and
/// persist jobs. The frontend refreshes the status on every `ocr-progress`
/// event, so a 900-image import turned into ~900 blocking main-thread round
/// trips against a mutex the worker was fighting for: the window stopped
/// repainting and the app looked frozen. Running the read on the blocking
/// pool keeps the main thread free.
#[tauri::command]
pub async fn get_queue_status(
    db: State<'_, DbState>,
    control: State<'_, Arc<OcrControl>>,
) -> Result<QueueStatus, AppError> {
    let db = db.inner().clone();
    let control = control.inner().clone();
    tauri::async_runtime::spawn_blocking(move || status(&db, &control))
        .await
        .map_err(|err| AppError::Internal(format!("queue status task failed: {err}")))?
}

#[tauri::command]
pub fn start_ocr_queue(
    db: State<'_, DbState>,
    control: State<'_, Arc<OcrControl>>,
    capture: State<'_, CaptureState>,
    app: AppHandle,
) -> Result<QueueStatus, AppError> {
    start_worker(&app, &db, &control, &capture);
    status(&db, &control)
}

#[tauri::command]
pub fn pause_ocr_queue(
    db: State<'_, DbState>,
    control: State<'_, Arc<OcrControl>>,
) -> Result<QueueStatus, AppError> {
    control.paused.store(true, Ordering::SeqCst);
    status(&db, &control)
}

#[tauri::command]
pub fn resume_ocr_queue(
    db: State<'_, DbState>,
    control: State<'_, Arc<OcrControl>>,
    capture: State<'_, CaptureState>,
    app: AppHandle,
) -> Result<QueueStatus, AppError> {
    control.paused.store(false, Ordering::SeqCst);
    start_worker(&app, &db, &control, &capture);
    status(&db, &control)
}

#[tauri::command]
pub fn retry_failed_ocr(
    db: State<'_, DbState>,
    control: State<'_, Arc<OcrControl>>,
    capture: State<'_, CaptureState>,
    app: AppHandle,
) -> Result<QueueStatus, AppError> {
    {
        let conn = db.lock()?;
        crate::db::queries::reset_failed_jobs(&conn)?;
    }
    start_worker(&app, &db, &control, &capture);
    status(&db, &control)
}
