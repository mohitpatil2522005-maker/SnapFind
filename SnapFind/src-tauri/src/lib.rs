// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
//
// Module wiring: `capture`, `commands`, `db`, `error`, `ocr`, `utils` are all
// wired here. Previously these directories existed as orphaned files that were
// not compiled; this crate roots them so `cargo check` covers the whole app.

mod android_folder;
mod capture;
mod commands;
mod db;
mod error;
pub mod i18n;
mod jina;
mod lan_share;
mod ocr;
mod qr;
mod utils;

use std::sync::Arc;

use tauri::{Emitter, Manager};

#[cfg(not(target_os = "android"))]
use tauri::menu::MenuBuilder;
#[cfg(not(target_os = "android"))]
use tauri::tray::TrayIconBuilder;

use crate::db::{DbState, open};
use crate::jina::indexer::EmbeddingControl;
use crate::jina::vector::EmbeddingCache;
use crate::ocr::OcrControl;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

/// Bring the running app forward when a second launch is refused.
#[cfg(not(target_os = "android"))]
fn focus_existing_window(app: &tauri::AppHandle) {
    let settings = app
        .get_webview_window("settings")
        .filter(|window| window.is_visible().unwrap_or(false));
    let target = settings.or_else(|| app.get_webview_window("main"));
    if let Some(window) = target {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Attempt to create the Tray icon with retry logic.
///
/// Windows can drop Shell_NotifyIcon submissions at logon before Explorer's
/// notification area is ready. This function tries to create the tray with
/// a retry mechanism to ensure it appears reliably.
#[cfg(not(target_os = "android"))]
fn try_create_tray_icon(
    app: tauri::AppHandle,
    menu: Arc<tauri::menu::Menu<tauri::Wry>>,
) -> Result<(), tauri::Error> {
    let tray_icon = {
        let img = ::image::load_from_memory(include_bytes!("../icons/32x32.png"))
            .map_err(|e| tauri::Error::Anyhow(anyhow::Error::new(e)))?;
        let (width, height) = (img.width(), img.height());
        tauri::image::Image::new_owned(img.to_rgba8().into_raw(), width, height)
    };
    TrayIconBuilder::new()
        .icon(tray_icon)
        .menu(menu.as_ref())
        .on_menu_event(|app, event| match event.id().as_ref() {
            "quit" => app.exit(0),
            "search" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                let _ = app.emit("search-summoned", ());
            }
            "settings" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                let _ = app.emit("settings-summoned", ());
            }
            "capture" => {
                let _ = app.emit("tray-capture", ());
            }
            "reindex" => {
                let _ = app.emit("tray-reindex", ());
            }
            _ => {}
        })
        .build(&app)?;
    Ok(())
}

#[cfg(not(target_os = "android"))]
fn setup_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let menu = MenuBuilder::new(app)
        .text("search", "Search SnapFind")
        .text("capture", "Smart capture")
        .text("settings", "Settings")
        .text("reindex", "Re-index")
        .separator()
        .text("quit", "Quit")
        .build()?;
    let menu = std::sync::Arc::new(menu);
    let app_clone = app.handle().clone();
    std::thread::spawn(move || {
        let start = std::time::Instant::now();
        let delay = if cfg!(windows) {
            std::time::Duration::from_millis(1000)
        } else {
            std::time::Duration::from_millis(800)
        };
        while start.elapsed() < delay {
            std::thread::sleep(std::time::Duration::from_millis(50));
            if let Some(window) = app_clone.get_webview_window("main") {
                if window.is_visible().unwrap_or(false) {
                    break;
                }
            }
        }
        let mut attempts = 0;
        let max_attempts = 3;
        while attempts < max_attempts {
            if try_create_tray_icon(app_clone.clone(), menu.clone()).is_ok() {
                return;
            }
            attempts += 1;
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        // Deep links first: the plugin parses launch URLs (OAuth / password
        // reset callbacks) during its own setup.
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_device_ai_apis::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(android_folder::android_folder_plugin());

    #[cfg(not(target_os = "android"))]
    {
        builder = builder
            // Single instance: launching SnapFind again (Start menu, tray shortcut,
            // portable exe, double click) must focus the window that is already
            // running instead of starting a second process with its own watcher,
            // OCR queue, tray icon and "Screenshot detected" toasts. The plugin
            // has to be registered before every other plugin.
            .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
                focus_existing_window(app);
            }))
            .plugin(tauri_plugin_global_shortcut::Builder::new().build());
    }

    // Login autostart (desktop only): backs the General "start with Windows"
    // toggle; state is reconciled with the setting at startup below.
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder.plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ));
    }

    builder
        .setup(|app| {
            // Propagating the path error lets Tauri surface it as a startup
            // failure instead of panicking — important on Android, where the
            // app data dir can be unavailable on first launch and a panic
            // shows as an instant "APK not open" crash with no log.
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;

            // Logs go to stdout and to <app data>/logs/snapfind.log, so
            // "Open log" in the About settings window reveals a real file.
            crate::utils::logging::init_logging(&data_dir);

            // Register the snapfind:// protocol for OAuth/reset callbacks
            // (no-op stub on mobile, where the manifest intent-filter in
            // gen/android declares the scheme instead).
            {
                use tauri_plugin_deep_link::DeepLinkExt as _;
                if let Err(err) = app.handle().deep_link().register("snapfind") {
                    tracing::warn!("deep-link protocol registration failed: {err}");
                }
            }

            let db_path = data_dir.join("snapfind.db");
            // SQLCipher builds (--features encrypted) take the passphrase
            // from the OS keyring (set via set_db_passphrase command), then
            // fall back to the SNAPFIND_DB_PASSPHRASE env var. Plain builds
            // ignore it (with a warning from db::apply_key). Never persisted
            // anywhere except the OS keychain.
            let db_passphrase = crate::commands::settings::stored_db_passphrase()
                .or_else(|| std::env::var("SNAPFIND_DB_PASSPHRASE").ok())
                .filter(|value| !value.is_empty());
            let conn = open(&db_path, db_passphrase.as_deref())?;
            // Weekly/monthly maintenance (ANALYZE/VACUUM/retention) runs on
            // this connection before the search connection opens; it is
            // best-effort and never blocks startup on failure.
            let maintenance = crate::db::maintenance::run_due_maintenance(&conn);
            if maintenance.analyzed || maintenance.vacuumed || maintenance.purged_soft_deleted > 0 {
                tracing::info!(
                    analyzed = maintenance.analyzed,
                    vacuumed = maintenance.vacuumed,
                    purged = maintenance.purged_soft_deleted,
                    "database maintenance ran"
                );
            }

            // Reconcile OS login-autostart with the setting (desktop only):
            // the toggle is the source of truth, the plugin mirrors it.
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                use tauri_plugin_autostart::ManagerExt as _;
                let want = crate::db::queries::get_setting(&conn, "start_with_windows")
                    .ok()
                    .flatten()
                    .map(|value| value == "true")
                    .unwrap_or(false);
                let autolaunch = app.handle().autolaunch();
                match autolaunch.is_enabled() {
                    Ok(current) if current != want => {
                        let result = if want {
                            autolaunch.enable()
                        } else {
                            autolaunch.disable()
                        };
                        match result {
                            Ok(()) => {
                                tracing::info!(enabled = want, "login autostart reconciled")
                            }
                            Err(err) => {
                                tracing::warn!("login autostart reconcile failed: {err}")
                            }
                        }
                    }
                    Ok(_) => {}
                    Err(err) => tracing::warn!("login autostart check failed: {err}"),
                }
            }

            let db = DbState(Arc::new(std::sync::Mutex::new(conn)));

            // Search uses its own connection so a slow semantic query (query
            // embedding + rerank) never blocks the OCR/import writer. WAL
            // allows concurrent readers next to the single writer.
            let search_conn = open(&db_path, db_passphrase.as_deref())?;
            let search_state = db::search::SearchState {
                db: Arc::new(std::sync::Mutex::new(search_conn)),
            };

            let ocr_control = Arc::new(OcrControl::new());
            let embedding_cache = Arc::new(EmbeddingCache::new());
            let embedding_control = Arc::new(EmbeddingControl::new());
            app.manage(db.clone());
            app.manage(search_state);
            app.manage(ocr_control.clone());
            app.manage(embedding_cache.clone());
            app.manage(embedding_control.clone());
            app.manage(capture::CaptureState::new());
            let capture_state = app.state::<capture::CaptureState>().inner().clone();
            if let Ok(conn) = app.state::<DbState>().lock() {
                commands::capture::load_settings(&capture_state, &conn);
            }

            // A `processing` row is necessarily orphaned now: single-instance
            // setup runs before this point and no OCR worker survives process
            // startup. Requeue immediately rather than waiting for the normal
            // 15-minute stale-claim sweep to elapse.
            let recovered_ocr_jobs = {
                let conn = db.lock()?;
                db::queries::recover_interrupted_ocr_jobs(&conn)?
            };
            if recovered_ocr_jobs > 0 {
                tracing::warn!(
                    recovered_ocr_jobs,
                    "requeued OCR jobs interrupted by prior shutdown"
                );
            }

            capture::smart::cleanup_temp_captures();
            ocr::orchestrator::start_worker(app.handle(), &db, &ocr_control, &capture_state);
            jina::indexer::start_worker(app.handle(), &db, &embedding_cache, &embedding_control);
            #[cfg(not(target_os = "android"))]
            capture::smart::register_hotkey(app.handle(), capture_state.clone(), db.clone());
            // Desktop-only: `notify` watches <Pictures>/Screenshots, which does
            // not exist on Android and must not spawn a thread at launch.
            #[cfg(not(target_os = "android"))]
            capture::watcher::start_watcher(app.handle().clone(), db, capture_state);
            #[cfg(target_os = "android")]
            let _ = &db;

            #[cfg(not(target_os = "android"))]
            let _ = setup_tray(app);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::capture::get_capture_settings,
            commands::capture::set_capture_setting,
            commands::capture::list_watched_folders,
            commands::capture::add_watched_folder,
            commands::capture::remove_watched_folder,
            #[cfg(not(target_os = "android"))]
            commands::capture::capture_screen_now,
            commands::capture::save_captured_screenshot,
            commands::capture::discard_captured,
            commands::capture::apply_filename_suggestion,
            commands::capture::dismiss_suggestion,
            commands::external::list_photo_locations,
            commands::external::list_external_images,
            commands::external::get_external_thumbnail,
            commands::external::get_external_data_url,
            commands::images::import_folder,
            commands::images::import_files,
            commands::images::copy_images,
            commands::images::copy_image_groups,
            commands::images::list_images,
            commands::images::get_image,
            commands::images::delete_image,
            commands::images::get_stats,
            commands::images::get_thumbnail,
            commands::images::get_image_data_url,
            commands::images::get_ocr_result,
            commands::images::get_thumbnail_cache_stats,
            commands::images::clear_thumbnail_cache,
            commands::images::list_drives,
            commands::ocr::get_queue_status,
            commands::ocr::start_ocr_queue,
            commands::ocr::pause_ocr_queue,
            commands::ocr::resume_ocr_queue,
            commands::ocr::retry_failed_ocr,
            commands::ocr::get_ocr_failures,
            commands::settings::get_settings,
            commands::settings::set_setting,
            commands::settings::db_encryption_available,
            commands::settings::db_passphrase_configured,
            commands::settings::set_db_passphrase,
            commands::settings::verify_db_passphrase,
            commands::settings::remove_db_passphrase,
            commands::settings::get_app_lock_status,
            commands::settings::set_app_lock_pin,
            commands::settings::verify_app_lock_pin,
            commands::settings::clear_app_lock_pin,
            #[cfg(not(target_os = "android"))]
            commands::settings::set_search_hotkey,
            commands::settings::get_supported_locales,
            commands::settings::get_ocr_language_suggestions,
            commands::app::open_data_folder,
            commands::app::open_log,
            commands::app::get_app_paths,
            commands::app::export_diagnostics,
            commands::sync::get_sync_status,
            commands::tags::list_tags,
            commands::tags::create_tag,
            commands::tags::update_tag,
            commands::tags::delete_tag,
            commands::tags::tag_image,
            commands::tags::untag_image,
            commands::tags::get_image_tags,
            commands::backup::export_library_jsonl,
            commands::backup::import_library_backup,
            commands::collections::list_smart_collections,
            commands::collections::create_smart_collection,
            commands::collections::update_smart_collection,
            commands::collections::delete_smart_collection,
            commands::collections::get_smart_collection_images,
            commands::models::read_model_bytes,
            commands::models::fetch_clip_tokenizer,
            commands::local_clip::local_clip_status,
            commands::local_clip::save_local_embedding,
            commands::local_clip::search_local_clip,
            commands::local_clip::clear_local_clip_index,
            commands::local_clip::list_unindexed_for_clip,
            commands::local_meaning::local_meaning_status,
            commands::local_meaning::save_local_meaning_embedding,
            commands::local_meaning::search_local_meaning,
            commands::local_meaning::clear_local_meaning_index,
            commands::local_meaning::list_unindexed_for_meaning,
            commands::telemetry::record_telemetry_event,
            commands::telemetry::record_crash_report,
            commands::models::list_models,
            commands::models::get_model_status,
            commands::models::save_model_chunk,
            commands::models::cancel_model_download,
            commands::search::search_images,
            commands::search::list_search_folders,
            commands::search::rebuild_search_index,
            commands::search::reindex_library,
            commands::semantic::get_semantic_status,
            commands::semantic::start_semantic_index,
            commands::semantic::pause_semantic_index,
            commands::semantic::resume_semantic_index,
            commands::semantic::rebuild_semantic_index,
            commands::semantic::retry_failed_embeddings,
            commands::semantic::set_jina_api_key,
            commands::semantic::clear_jina_api_key,
            commands::semantic::test_jina_connection,
            commands::semantic::jina_key_configured,
            commands::share::get_supabase_config,
            commands::share::upload_gallery_photos,
            commands::share::get_gallery_details,
            commands::share::update_gallery_settings,
            commands::share::delete_gallery_photo,
            commands::share::export_selections_csv,
            commands::share::copy_client_selected_originals,
            commands::share::collect_folder_for_gallery,
            commands::share::export_offline_html_gallery,
            commands::share::read_image_camera_exif,
            lan_share::start_lan_share,
            lan_share::stop_lan_share,
            lan_share::get_lan_share_status,
            commands::auth::get_auth_config,
            commands::auth::local_register,
            commands::auth::local_login,
            commands::auth::local_session,
            commands::auth::local_logout,
            commands::auth::delete_local_account,
            commands::auth::auth_token_get,
            commands::auth::auth_token_set,
            commands::auth::auth_token_delete,
            commands::qr::qr_share_host,
            commands::qr::qr_share_join,
            commands::qr::qr_share_offer,
            commands::qr::qr_share_download,
            commands::qr::qr_share_disconnect,
            commands::qr::qr_share_pause,
            commands::qr::qr_share_status,
            commands::visual::plan_similar_folders,
            commands::visual::search_by_image,
            commands::visual::search_similar_images,
            commands::visual::get_image_groups,
            commands::visual::get_group_members,
            commands::visual::get_group_images,
            commands::visual::get_image_groups_for_image,
            commands::visual::rebuild_image_groups,
            commands::visual::create_image_group,
            commands::visual::rename_image_group,
            commands::visual::delete_image_group,
            commands::visual::add_image_to_group,
            commands::visual::remove_image_from_group,
            commands::visual::image_group_similarity,
            commands::faces::face_models_status,
            commands::faces::download_face_models,
            commands::faces::read_face_model,
            commands::faces::get_face_status,
            commands::faces::set_face_search_enabled,
            commands::faces::list_images_for_face_scan,
            commands::faces::get_face_scan_source,
            commands::faces::save_face_scan,
            commands::faces::get_image_faces,
            commands::faces::list_face_overview,
            commands::faces::search_by_face,
            commands::faces::search_by_face_id,
            commands::faces::rebuild_face_people,
            commands::faces::list_face_people,
            commands::faces::get_face_person_images,
            commands::faces::rename_face_person,
            commands::faces::delete_face_person,
            commands::faces::clear_face_index,
            // App-local Android SAF folder import (no-op error on desktop).
            android_folder::pick_android_folder,
            android_folder::import_android_folder,
            android_folder::release_android_folder,
            android_folder::android_free_space,
            commands::android_library::remove_library_folder,
            commands::android_library::rescan_android_folder,
            commands::android_library::list_android_folders,
            commands::android_library::remember_android_folder,
            commands::android_library::forget_android_folder,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, event| {
            // The QR sidecar is a child `node` process: without this hook it
            // is orphaned (holding its DHT sessions) after the app exits.
            if matches!(event, tauri::RunEvent::ExitRequested { .. }) {
                crate::qr::sidecar::shutdown_sidecar();
                crate::lan_share::shutdown();
            }
        });
}
