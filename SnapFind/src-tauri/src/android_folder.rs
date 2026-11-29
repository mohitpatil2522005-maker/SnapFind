//! Bridge to the app-local Android folder-import plugin (`SnapFindPlugin`).
//!
//! Android has no filesystem folder picker that Tauri's dialog plugin can drive
//! for directories — the dialog plugin only implements single-file
//! `ACTION_GET_CONTENT`, and the storage layer cannot read `content://` trees
//! anyway. SnapFind therefore ships its own tiny Tauri Android plugin
//! (`com.mohit.snapfind.SnapFindPlugin`) that:
//!
//!   * launches `ACTION_OPEN_DOCUMENT_TREE` (persistable grant) and resolves the
//!     tree with its display name, or rejects on cancel;
//!   * recursively copies every supported image from the tree into
//!     app-private storage (`filesDir/imports/<folder>/…`) and returns absolute
//!     local paths plus a downscale/quality report for the normal import pipeline;
//!   * releases the persistable grant when the folder is removed.
//!
//! Copied files keep flowing through the existing `import_files` pipeline
//! (hash → probe → thumbnail → OCR queue → FTS), so search and indexing work
//! without touching the desktop import path.

use serde::{Deserialize, Serialize};
use tauri::ipc;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::State;

/// Picked folder returned by the Android `ACTION_OPEN_DOCUMENT_TREE` picker.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderPick {
    pub uri: String,
    pub name: String,
}

/// Result of copying a picked folder into app-private storage.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderImportReport {
    pub folder: String,
    pub paths: Vec<String>,
    pub skipped: u32,
    pub bytes: i64,
    pub availableBytes: i64,
}

/// Free space (bytes) in the app-private storage directory.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FreeSpace {
    pub availableBytes: i64,
}

/// Holds the Android-only plugin handle; commands are stubs elsewhere.
#[derive(Clone, Default)]
pub struct AndroidFolder(pub Option<PluginHandle<tauri::Wry>>);

fn android_folder_plugin<R: tauri::Runtime>() -> TauriPlugin<R> {
    Builder::new("snapfind-android")
        .invoke_handler(
            ipc::generate_handler![
                android_pick_folder,
                android_import_folder,
                android_release_folder,
                android_free_space
            ],
        )
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle: PluginHandle<R> = api
                    .register_android_plugin("com.mohit.snapfind", "SnapFindPlugin")
                    .map_err(|e| -> Box<dyn std::error::Error> {
                        std::io::Error::other(e.to_string()).into()
                    })?;
                app.manage(AndroidFolder(Some(handle)));
            }
            #[cfg(not(target_os = "android"))]
            {
                let _ = (app, api);
            }
            Ok(())
        })
        .build()
}

#[tauri::command]
pub async fn android_pick_folder(app: tauri::AppHandle) -> Result<Option<FolderPick>, String> {
    let state = app.state::<AndroidFolder>();
    #[cfg(target_os = "android")]
    {
        let handle = state.0.clone().expect("android folder handle missing");
        let result = handle
            .run_mobile_plugin_async::<Option<FolderPick>>("pickFolder", ())
            .await
            .map_err(|e| e.to_string())?;
        Ok(result?)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = state;
        let _ = app;
        Err("Folder picking is Android-only".to_string())
    }
}

#[tauri::command]
pub async fn android_import_folder(
    app: tauri::AppHandle,
    uri: String,
    folder_name: Option<String>,
    max_dimension: Option<u32>,
    quality: Option<u32>,
) -> Result<FolderImportReport, String> {
    let state = app.state::<AndroidFolder>();
    #[cfg(target_os = "android")]
    {
        let handle = state.0.clone().expect("android folder handle missing");
        let payload = serde_json::json!({
            "uri": uri,
            "folderName": folder_name.unwrap_or_else(|| "Imported folder".to_string()),
            "maxDimension": max_dimension.unwrap_or(2048),
            "quality": quality.unwrap_or(85),
        });
        let report: FolderImportReport = handle
            .run_mobile_plugin_async::<FolderImportReport>("importFolder", payload)
            .await
            .map_err(|e| e.to_string())?;
        Ok(report)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (state, app, uri, folder_name, max_dimension, quality);
        Err("Folder importing is Android-only".to_string())
    }
}

#[tauri::command]
pub async fn android_release_folder(
    app: tauri::AppHandle,
    uri: String,
) -> Result<(), String> {
    let state = app.state::<AndroidFolder>();
    #[cfg(target_os = "android")]
    {
        let handle = state.0.clone().expect("android folder handle missing");
        handle
            .run_mobile_plugin_async::<()>("releaseFolder", serde_json::json! { "uri": uri })
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (state, app, uri);
        Err("Folder releasing is Android-only".to_string())
    }
}

#[tauri::command]
pub async fn android_free_space(_app: tauri::AppHandle) -> Result<FreeSpace, String> {
    #[cfg(target_os = "android")]
    {
        let state = _app.state::<AndroidFolder>();
        let handle = state.0.clone().expect("android folder handle missing");
        let space: FreeSpace = handle
            .run_mobile_plugin_async::<FreeSpace>("freeSpace", ())
            .await
            .map_err(|e| e.to_string())?;
        Ok(space)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = _app;
        Err("Folder queries are Android-only".to_string())
    }
}
