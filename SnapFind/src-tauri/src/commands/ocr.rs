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

#[tauri::command]
pub fn get_queue_status(
    db: State<'_, DbState>,
    control: State<'_, Arc<OcrControl>>,
) -> Result<QueueStatus, AppError> {
    status(&db, &control)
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
