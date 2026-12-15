//! Bridge to the app-local Android folder-import plugin (`SnapFindPlugin`).
//!
//! Android's dialog plugin cannot pick directories and Rust `walkdir` cannot
//! read `content://` trees. SnapFind ships a tiny Tauri Android plugin that
//! launches `ACTION_OPEN_DOCUMENT_TREE`, copies supported images into app-private
//! storage, and releases the persisted grant on removal. The copies flow through
//! the ordinary `import_files` pipeline, so desktop code stays untouched.
//! Desktop builds register the same commands, which simply return an error.

use serde::{Deserialize, Serialize};
use tauri::Manager;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};

/// Folder returned by the Android document-tree picker.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderPick {
    pub uri: String,
    pub name: String,
}

/// Result of copying a picked tree into app-private storage.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderImportReport {
    pub folder: String,
    pub paths: Vec<String>,
    pub skipped: u32,
    pub bytes: i64,
    pub available_bytes: i64,
}

/// Free bytes reported by the Kotlin plugin's StatFs check.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FreeSpace {
    pub available_bytes: i64,
}

/// Android-only plugin handle; `None` on desktop.
#[derive(Clone)]
pub struct AndroidFolder(pub Option<PluginHandle<tauri::Wry>>);

/// Register the plugin and expose its commands. On desktop `AndroidFolder` is
/// still managed (with `None`) so every command degrades to a clear error.
pub fn android_folder_plugin() -> TauriPlugin<tauri::Wry> {
    Builder::new("snapfind-android")
        .invoke_handler(tauri::generate_handler![
            pick_android_folder,
            import_android_folder,
            release_android_folder,
            android_free_space,
        ])
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle: PluginHandle<tauri::Wry> = api
                    .register_android_plugin("com.mohit.snapfind", "SnapFindPlugin")
                    .map_err(|e| -> Box<dyn std::error::Error> { e.to_string().into() })?;
                app.manage(AndroidFolder(Some(handle)));
            }
            #[cfg(not(target_os = "android"))]
            {
                let _ = api;
                app.manage(AndroidFolder(None));
            }
            Ok(())
        })
        .build()
}

#[cfg(target_os = "android")]
fn android_handle(app: &tauri::AppHandle) -> Result<PluginHandle<tauri::Wry>, String> {
    app.try_state::<AndroidFolder>()
        .and_then(|state| state.0.clone())
        .ok_or_else(|| "Android folder plugin is not registered".to_string())
}

#[cfg(target_os = "android")]
fn is_cancel(error: &str) -> bool {
    error.to_ascii_lowercase().contains("cancel")
}

/// Open the system folder picker; a cancelled picker resolves to `None`.
#[tauri::command]
pub async fn pick_android_folder(app: tauri::AppHandle) -> Result<Option<FolderPick>, String> {
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        return Err("Android folder import is only available on Android".to_string());
    }
    #[cfg(target_os = "android")]
    {
        let handle = android_handle(&app)?;
        match handle
            .run_mobile_plugin_async::<FolderPick>("pickFolder", ())
            .await
        {
            Ok(folder) => Ok(Some(folder)),
            Err(err) if is_cancel(&err.to_string()) => Ok(None),
            Err(err) => Err(err.to_string()),
        }
    }
}

/// Copy every supported image below `uri` into app-private storage.
/// Downscale defaults (2048 px / JPEG 85) match the Kotlin plugin.
pub async fn copy_folder(
    app: &tauri::AppHandle,
    uri: String,
    folder_name: Option<String>,
    max_dimension: Option<u32>,
    quality: Option<u32>,
) -> Result<FolderImportReport, String> {
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, uri, folder_name, max_dimension, quality);
        Err("Android folder import is only available on Android".to_string())
    }
    #[cfg(target_os = "android")]
    {
        let handle = android_handle(app)?;
        let payload = serde_json::json!({
            "uri": uri,
            "folderName": folder_name.unwrap_or_else(|| "Imported folder".to_string()),
            "maxDimension": max_dimension.unwrap_or(2048),
            "quality": quality.unwrap_or(85),
        });
        handle
            .run_mobile_plugin_async::<FolderImportReport>("importFolder", payload)
            .await
            .map_err(|e| e.to_string())
    }
}

/// Tauri command wrapper around [`copy_folder`].
#[tauri::command]
pub async fn import_android_folder(
    app: tauri::AppHandle,
    uri: String,
    folder_name: Option<String>,
    max_dimension: Option<u32>,
    quality: Option<u32>,
) -> Result<FolderImportReport, String> {
    copy_folder(&app, uri, folder_name, max_dimension, quality).await
}

/// Release the persisted SAF grant when the folder is removed.
#[tauri::command]
pub async fn release_android_folder(app: tauri::AppHandle, uri: String) -> Result<(), String> {
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, uri);
        return Err("Android folder release is only available on Android".to_string());
    }
    #[cfg(target_os = "android")]
    {
        let handle = android_handle(&app)?;
        handle
            .run_mobile_plugin_async::<()>("releaseFolder", serde_json::json!({ "uri": uri }))
            .await
            .map_err(|e| e.to_string())
    }
}

/// One ML Kit text block; coordinates are normalized 0.0–1.0 by the plugin.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlKitBlock {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub confidence: Option<f64>,
}

/// ML Kit recognition result for one image (bundled models, fully offline).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlKitResult {
    pub text: String,
    pub blocks: Vec<MlKitBlock>,
}

/// Recognize text in a local image file with ML Kit (Android only).
///
/// This is the Android OCR engine: `tauri-plugin-device-ai-apis` returned a
/// generic platform error for every job on device (2026-12-15), leaving the
/// library unindexed. The Kotlin side runs one bundled recognizer per script
/// in `languages` and merges the blocks.
pub async fn recognize_text_mlkit(
    app: &tauri::AppHandle,
    path: &str,
    languages: &[String],
) -> Result<MlKitResult, String> {
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, path, languages);
        Err("ML Kit OCR is only available on Android".to_string())
    }
    #[cfg(target_os = "android")]
    {
        let handle = android_handle(app)?;
        handle
            .run_mobile_plugin_async::<MlKitResult>(
                "recognizeText",
                serde_json::json!({ "path": path, "languages": languages }),
            )
            .await
            .map_err(|e| e.to_string())
    }
}

/// Free bytes in app storage for the pre-import space check.
#[tauri::command]
pub async fn android_free_space(app: tauri::AppHandle) -> Result<FreeSpace, String> {
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        return Err("Android storage queries are only available on Android".to_string());
    }
    #[cfg(target_os = "android")]
    {
        let handle = android_handle(&app)?;
        handle
            .run_mobile_plugin_async::<FreeSpace>("freeSpace", ())
            .await
            .map_err(|e| e.to_string())
    }
}
