//! Tauri commands for QR-code photo sharing (AlterSend P2P sidecar bridge).
//! See `src/tauri/commands.ts` for the typed frontend wrappers.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::AppHandle;

use crate::error::AppError;
use crate::qr::sidecar::{Sidecar, get_sidecar};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrPeer {
    pub id: String,
    pub connected_at: i64,
    pub relayed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrShareSession {
    pub topic: String,
    pub status: String,
    pub role: Option<String>,
    pub peers: Vec<QrPeer>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrOfferReport {
    pub accepted: usize,
    pub rejected: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrDownloadRequest {
    pub transfer_id: String,
    pub file_id: String,
    pub path: String,
    pub name: Option<String>,
    pub size: Option<u64>,
    pub target_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrDownloadResult {
    pub file_id: Option<String>,
    pub file_name: String,
    pub ok: bool,
    pub saved_to: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrDownloadReport {
    pub files: Vec<QrDownloadResult>,
}

/// Host a share session. The sidecar generates the topic and returns it.
#[tauri::command]
pub async fn qr_share_host(app: AppHandle) -> Result<QrShareSession, AppError> {
    let sidecar = sidecar(&app)?;
    let data = sidecar.call("host", json!({})).await?;
    Ok(session_from_data(&data, ""))
}

/// Join a share session by topic. The topic must be exactly 64 hex chars.
#[tauri::command]
pub async fn qr_share_join(app: AppHandle, topic: String) -> Result<QrShareSession, AppError> {
    if !is_valid_topic(&topic) {
        return Err(AppError::InvalidInput("Invalid topic format".into()));
    }
    let sidecar = sidecar(&app)?;
    let data = sidecar.call("join", json!({"topic": topic})).await?;
    Ok(session_from_data(&data, ""))
}

/// Offer local images to the peer. Paths with unsupported extensions are
/// dropped and reported in `rejected`.
#[tauri::command]
pub async fn qr_share_offer(app: AppHandle, paths: Vec<String>) -> Result<QrOfferReport, AppError> {
    if paths.is_empty() {
        return Err(AppError::InvalidInput("No items selected to share".into()));
    }
    let (files, mut rejected) = partition_supported(paths);
    if files.is_empty() {
        return Ok(QrOfferReport {
            accepted: 0,
            rejected,
        });
    }

    let sidecar = sidecar(&app)?;
    let data = sidecar.call("shareFiles", json!({"files": files})).await?;

    if let Some(sidecar_rejected) = data.get("rejected").and_then(|value| value.as_array()) {
        for item in sidecar_rejected {
            if let Some(path) = item.as_str() {
                if !rejected.iter().any(|existing| existing == path) {
                    rejected.push(path.to_string());
                }
            }
        }
    }
    let accepted = data
        .get("accepted")
        .and_then(|value| value.as_u64())
        .unwrap_or(0) as usize;
    Ok(QrOfferReport { accepted, rejected })
}

/// Defense in depth for peer-supplied paths: normalize to a relative path
/// with no drive/anchor and no `.`/`..` segments, so the destination can
/// never escape the chosen target directory even if the sidecar's own
/// checks regress. (The sidecar validates again in `receiver.ts`.)
fn safe_relative_path(raw: &str) -> String {
    let mut segments: Vec<&str> = raw
        .split(['/', '\\'])
        .filter(|seg| !seg.is_empty() && *seg != "." && *seg != "..")
        .collect();
    // Drop a leading Windows drive segment such as `C:`.
    if segments
        .first()
        .is_some_and(|seg| seg.len() == 2 && seg.ends_with(':'))
    {
        segments.remove(0);
    }
    if segments.is_empty() {
        "file".to_string()
    } else {
        segments.join("/")
    }
}

/// Download offered files from the peer into `target_dir`.
#[tauri::command]
pub async fn qr_share_download(
    app: AppHandle,
    files: Vec<QrDownloadRequest>,
    target_dir: String,
) -> Result<QrDownloadReport, AppError> {
    if files.is_empty() {
        return Err(AppError::InvalidInput(
            "no files were selected to download".into(),
        ));
    }
    let default_target_dir = target_dir;
    let requests: Vec<serde_json::Value> = files
        .iter()
        .map(|file| {
            json!({
                "transferId": file.transfer_id,
                "fileId": file.file_id,
                "path": safe_relative_path(&file.path),
                "targetDir": file.target_dir.clone().unwrap_or_else(|| default_target_dir.clone()),
            })
        })
        .collect();

    let sidecar = sidecar(&app)?;
    let data = sidecar
        .call("downloadFiles", json!({"files": requests}))
        .await?;
    Ok(download_report_from_data(&data))
}

/// Disconnect from the current session.
#[tauri::command]
pub async fn qr_share_disconnect(app: AppHandle) -> Result<(), AppError> {
    let sidecar = sidecar(&app)?;
    let _ = sidecar.call("disconnect", json!({})).await?;
    Ok(())
}

/// Pause an in-flight file download.
#[tauri::command]
pub async fn qr_share_pause(app: AppHandle, file_id: String) -> Result<(), AppError> {
    let sidecar = sidecar(&app)?;
    let _ = sidecar
        .call("pauseDownload", json!({"fileId": file_id}))
        .await?;
    Ok(())
}

/// Current session status.
#[tauri::command]
pub async fn qr_share_status(app: AppHandle) -> Result<QrShareSession, AppError> {
    let sidecar = sidecar(&app)?;
    let data = sidecar.call("status", json!({})).await?;
    Ok(session_from_data(&data, ""))
}

fn sidecar(app: &AppHandle) -> Result<Sidecar, AppError> {
    get_sidecar(app)
}

/// A topic is exactly 64 ASCII hex characters.
fn is_valid_topic(topic: &str) -> bool {
    topic.len() == 64 && topic.chars().all(|ch| ch.is_ascii_hexdigit())
}

/// Split offered paths into (supported-image requests, rejected paths).
fn partition_supported(paths: Vec<String>) -> (Vec<serde_json::Value>, Vec<String>) {
    let mut files = Vec::with_capacity(paths.len());
    let mut rejected = Vec::new();
    for raw in paths {
        let path = PathBuf::from(&raw);
        if crate::utils::is_supported_image(&path) {
            let name = path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default();
            files.push(json!({"path": raw, "name": name}));
        } else {
            rejected.push(raw);
        }
    }
    (files, rejected)
}

fn session_from_data(data: &serde_json::Value, fallback_topic: &str) -> QrShareSession {
    let topic = data
        .get("topic")
        .and_then(|value| value.as_str())
        .unwrap_or(fallback_topic)
        .to_string();
    let status = data
        .get("status")
        .and_then(|value| value.as_str())
        .unwrap_or("unknown")
        .to_string();
    let role = data
        .get("role")
        .and_then(|value| value.as_str())
        .map(str::to_string);
    let peers = data
        .get("peers")
        .and_then(|value| value.as_array())
        .map(|array| array.iter().filter_map(peer_from_value).collect())
        .unwrap_or_default();
    QrShareSession {
        topic,
        status,
        role,
        peers,
    }
}

fn peer_from_value(value: &serde_json::Value) -> Option<QrPeer> {
    let id = value
        .get("id")
        .and_then(|value| value.as_str())?
        .to_string();
    let connected_at = value
        .get("connectedAt")
        .and_then(|value| value.as_i64())
        .unwrap_or(0);
    let relayed = value
        .get("relayed")
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    Some(QrPeer {
        id,
        connected_at,
        relayed,
    })
}

fn download_report_from_data(data: &serde_json::Value) -> QrDownloadReport {
    let files = data
        .get("files")
        .and_then(|value| value.as_array())
        .map(|array| {
            array
                .iter()
                .filter_map(download_result_from_value)
                .collect()
        })
        .unwrap_or_default();
    QrDownloadReport { files }
}

fn download_result_from_value(value: &serde_json::Value) -> Option<QrDownloadResult> {
    let file_id = value
        .get("fileId")
        .and_then(|value| value.as_str())
        .map(str::to_string);
    let file_name = value
        .get("fileName")
        .and_then(|value| value.as_str())
        .map(str::to_string)
        .unwrap_or_default();
    let ok = value
        .get("ok")
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    let saved_to = value
        .get("savedTo")
        .and_then(|value| value.as_str())
        .map(str::to_string);
    let message = value
        .get("message")
        .and_then(|value| value.as_str())
        .map(str::to_string);
    Some(QrDownloadResult {
        file_id,
        file_name,
        ok,
        saved_to,
        message,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn topic_must_be_64_hex_chars() {
        assert!(is_valid_topic(&"a".repeat(64)));
        assert!(!is_valid_topic(&"g".repeat(64)));
        assert!(!is_valid_topic(&"a".repeat(63)));
        assert!(!is_valid_topic(""));
    }

    #[test]
    fn offer_partitions_supported_images_only() {
        // Build the paths with the platform separator. Literal "C:\\p\\a.jpg"
        // strings made this test Windows-only: on Linux `Path::file_name()` does
        // not treat `\` as a separator, so the "name" came back as the whole
        // path and the assertion failed on CI.
        let dir = PathBuf::from("p");
        let join = |name: &str| dir.join(name).to_string_lossy().into_owned();
        let (files, rejected) = partition_supported(vec![
            join("a.jpg"),
            join("b.PNG"),
            join("notes.txt"),
            join("c.heic"),
        ]);
        assert_eq!(files.len(), 2);
        assert_eq!(files[0]["name"], "a.jpg");
        assert_eq!(files[1]["name"], "b.PNG");
        assert_eq!(rejected, vec![join("notes.txt"), join("c.heic")]);
    }

    #[test]
    fn peer_paths_cannot_escape_the_target_dir() {
        assert_eq!(safe_relative_path("../../evil.jpg"), "evil.jpg");
        assert_eq!(safe_relative_path("..\\..\\evil.jpg"), "evil.jpg");
        assert_eq!(safe_relative_path("C:\\photos\\a.jpg"), "photos/a.jpg");
        assert_eq!(safe_relative_path("/etc/passwd"), "etc/passwd");
        assert_eq!(safe_relative_path("holiday/img 1.jpg"), "holiday/img 1.jpg");
        assert_eq!(safe_relative_path(""), "file");
        assert_eq!(safe_relative_path(".."), "file");
    }
}
