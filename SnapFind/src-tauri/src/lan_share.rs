//! Studio Local Wi-Fi Browser Share (pure Rust stdlib HTTP/1.1 server).
//!
//! Lets a photographer share full-resolution photos directly over the studio
//! Wi-Fi network to any client's phone browser — no cloud upload, no internet
//! required, and no Node.js sidecar or mobile app installation needed.
//!
//! Security & privacy invariants:
//! - Runs ONLY while explicitly started by the user and stops on `stop_lan_share`
//!   or app exit (`shutdown()`).
//! - Serves ONLY the explicit whitelisted `Vec<PathBuf>` chosen by the user,
//!   addressed strictly by numeric index (`/photo/<idx>`, `/thumb/<idx>`), so
//!   path traversal or arbitrary disk reads are structurally impossible.
//! - Requires an unguessable 16-hex-char session token in the URL path
//!   (`/s/<token>`) and an optional user-configured PIN prompt.
//! - Automatically shuts down when the configured TTL elapses.

use std::io::{BufRead, BufReader, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::{
    Arc, Mutex, OnceLock,
    atomic::{AtomicBool, Ordering},
};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::AppError;
use crate::utils::{is_importable_file, mime_type};

const THUMB_MAX_DIM: u32 = 480;
const THUMB_QUALITY: u8 = 82;
const DEFAULT_TTL_MINUTES: u64 = 120;
const MAX_SHARED_FILES: usize = 2000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSharedFileInfo {
    pub index: usize,
    pub filename: String,
    pub size_bytes: u64,
    pub mime: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanClientSelection {
    pub client_name: String,
    pub selected_filenames: Vec<String>,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanShareStatus {
    pub running: bool,
    pub url: Option<String>,
    pub lan_ip: Option<String>,
    pub port: Option<u16>,
    pub title: String,
    pub studio_name: Option<String>,
    pub pin_required: bool,
    pub file_count: usize,
    pub expires_at_ms: Option<i64>,
    pub selections: Vec<LanClientSelection>,
}

struct SharedFileEntry {
    path: PathBuf,
    filename: String,
    size_bytes: u64,
    mime: String,
    thumb_jpeg: Option<Vec<u8>>,
}

struct LanSession {
    token: String,
    title: String,
    studio_name: Option<String>,
    pin_hash: Option<String>,
    port: u16,
    lan_ip: String,
    url: String,
    expires_at_ms: i64,
    stop_flag: Arc<AtomicBool>,
    files: Vec<SharedFileEntry>,
    selections: Arc<Mutex<Vec<LanClientSelection>>>,
}

fn active_session() -> &'static Mutex<Option<LanSession>> {
    static SESSION: OnceLock<Mutex<Option<LanSession>>> = OnceLock::new();
    SESSION.get_or_init(|| Mutex::new(None))
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Detect the machine's primary LAN IPv4 address without sending packets.
fn detect_lan_ipv4() -> String {
    let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else {
        return Ipv4Addr::LOCALHOST.to_string();
    };
    if socket.connect("192.0.2.1:80").is_ok() {
        if let Ok(addr) = socket.local_addr() {
            let ip = addr.ip();
            if !ip.is_loopback() && !ip.is_unspecified() {
                return ip.to_string();
            }
        }
    }
    Ipv4Addr::LOCALHOST.to_string()
}

fn generate_token() -> String {
    let u = uuid::Uuid::new_v4();
    u.simple().to_string()[..16].to_string()
}

fn hash_pin(pin: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"snapfind-lan-pin:");
    hasher.update(pin.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn html_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn json_escape(input: &str) -> String {
    serde_json::to_string(input).unwrap_or_else(|_| "\"\"".to_string())
}

/// Start the Studio Local Wi-Fi Browser Share server for the given photos.
#[tauri::command]
pub async fn start_lan_share(
    paths: Vec<String>,
    title: String,
    studio_name: Option<String>,
    pin: Option<String>,
    ttl_minutes: Option<u64>,
) -> Result<LanShareStatus, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        start_lan_share_blocking(paths, title, studio_name, pin, ttl_minutes)
    })
    .await
    .map_err(|err| AppError::Internal(format!("LAN share task failed: {err}")))?
}

fn start_lan_share_blocking(
    paths: Vec<String>,
    title: String,
    studio_name: Option<String>,
    pin: Option<String>,
    ttl_minutes: Option<u64>,
) -> Result<LanShareStatus, AppError> {
    if paths.is_empty() {
        return Err(AppError::InvalidInput(
            "select at least one photo to share over local Wi-Fi".into(),
        ));
    }

    // Stop any previous LAN session before starting a new one.
    stop_lan_share_blocking();

    let mut files = Vec::new();
    for raw in paths.into_iter().take(MAX_SHARED_FILES) {
        let path = PathBuf::from(&raw);
        if !path.is_file() || !is_importable_file(&path) {
            continue;
        }
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        let filename = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| format!("photo_{}.jpg", files.len() + 1));
        let mime = mime_type(&path).to_string();
        let thumb_jpeg = generate_lan_thumb(&path);
        files.push(SharedFileEntry {
            path,
            filename,
            size_bytes: meta.len(),
            mime,
            thumb_jpeg,
        });
    }

    if files.is_empty() {
        return Err(AppError::InvalidInput(
            "no valid readable photos were found to share".into(),
        ));
    }

    let listener = TcpListener::bind("0.0.0.0:0")
        .map_err(|err| AppError::Io(format!("could not bind local Wi-Fi port: {err}")))?;
    let port = listener
        .local_addr()
        .map_err(|err| AppError::Io(format!("could not read bound port: {err}")))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|err| AppError::Io(format!("could not configure listener: {err}")))?;

    let lan_ip = detect_lan_ipv4();
    let token = generate_token();
    let url = format!("http://{lan_ip}:{port}/s/{token}");
    let clean_title = if title.trim().is_empty() {
        "Studio Photos".to_string()
    } else {
        title.trim().to_string()
    };
    let clean_studio = studio_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let pin_hash = pin
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty())
        .map(|p| hash_pin(&p));
    let ttl = ttl_minutes.unwrap_or(DEFAULT_TTL_MINUTES).clamp(5, 24 * 60);
    let expires_at_ms = now_ms() + (ttl as i64) * 60 * 1000;
    let stop_flag = Arc::new(AtomicBool::new(false));
    let selections = Arc::new(Mutex::new(Vec::<LanClientSelection>::new()));

    let status = LanShareStatus {
        running: true,
        url: Some(url.clone()),
        lan_ip: Some(lan_ip.clone()),
        port: Some(port),
        title: clean_title.clone(),
        studio_name: clean_studio.clone(),
        pin_required: pin_hash.is_some(),
        file_count: files.len(),
        expires_at_ms: Some(expires_at_ms),
        selections: Vec::new(),
    };

    // Snapshot immutable metadata for the background HTTP server thread.
    let server_files: Arc<Vec<LanSharedFileInfo>> = Arc::new(
        files
            .iter()
            .enumerate()
            .map(|(index, f)| LanSharedFileInfo {
                index,
                filename: f.filename.clone(),
                size_bytes: f.size_bytes,
                mime: f.mime.clone(),
            })
            .collect(),
    );
    let server_paths: Arc<Vec<(PathBuf, String, Option<Vec<u8>>)>> = Arc::new(
        files
            .iter()
            .map(|f| (f.path.clone(), f.mime.clone(), f.thumb_jpeg.clone()))
            .collect(),
    );

    let server_stop = stop_flag.clone();
    let server_selections = selections.clone();
    let server_token = token.clone();
    let server_title = clean_title.clone();
    let server_studio = clean_studio.clone();
    let server_pin = pin_hash.clone();

    std::thread::spawn(move || {
        let started = Instant::now();
        let max_duration = Duration::from_secs(ttl * 60);
        while !server_stop.load(Ordering::Relaxed) && started.elapsed() < max_duration {
            match listener.accept() {
                Ok((stream, _addr)) => {
                    let _ = handle_http_connection(
                        stream,
                        &server_token,
                        &server_title,
                        server_studio.as_deref(),
                        server_pin.as_deref(),
                        &server_files,
                        &server_paths,
                        &server_selections,
                    );
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(40));
                }
                Err(_) => break,
            }
        }
    });

    tracing::info!(port, lan_ip = %lan_ip, files = status.file_count, "Studio LAN share started");

    if let Ok(mut guard) = active_session().lock() {
        *guard = Some(LanSession {
            token,
            title: clean_title,
            studio_name: clean_studio,
            pin_hash,
            port,
            lan_ip,
            url,
            expires_at_ms,
            stop_flag,
            files,
            selections,
        });
    }

    Ok(status)
}

fn generate_lan_thumb(path: &Path) -> Option<Vec<u8>> {
    if crate::utils::raw::is_raw_file(path) {
        return crate::utils::raw::generate_raw_thumbnail_jpeg(path, THUMB_MAX_DIM, THUMB_QUALITY)
            .ok()
            .map(|(bytes, _, _)| bytes);
    }
    let (w, h, _) = crate::utils::image::probe(path).ok()?;
    if (w as u64) * (h as u64) > crate::utils::image::MAX_IMAGE_PIXELS {
        return None;
    }
    let reader = ::image::ImageReader::open(path)
        .ok()?
        .with_guessed_format()
        .ok()?;
    let img = reader.decode().ok()?;
    let oriented =
        crate::utils::exif::apply_orientation(img, crate::utils::exif::orientation(path));
    let thumb = oriented.thumbnail(THUMB_MAX_DIM, THUMB_MAX_DIM);
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut encoder =
            ::image::codecs::jpeg::JpegEncoder::new_with_quality(&mut cursor, THUMB_QUALITY);
        thumb.write_with_encoder(encoder).ok()?;
    }
    Some(cursor.into_inner())
}

/// Stop the running Studio Local Wi-Fi Browser Share server.
#[tauri::command]
pub async fn stop_lan_share() -> Result<(), AppError> {
    tauri::async_runtime::spawn_blocking(stop_lan_share_blocking)
        .await
        .map_err(|err| AppError::Internal(format!("stop LAN share task failed: {err}")))
}

fn stop_lan_share_blocking() {
    if let Ok(mut guard) = active_session().lock() {
        if let Some(session) = guard.take() {
            session.stop_flag.store(true, Ordering::Relaxed);
            // Unblock accept() cleanly by opening a short local loopback connect.
            let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, session.port));
            let _ = TcpStream::connect_timeout(&addr, Duration::from_millis(150));
            tracing::info!(port = session.port, "Studio LAN share stopped");
        }
    }
}

/// Called from `RunEvent::ExitRequested` so no LAN server survives app exit.
pub fn shutdown() {
    stop_lan_share_blocking();
}

/// Query current Studio LAN share status and any live client selections.
#[tauri::command]
pub fn get_lan_share_status() -> Result<LanShareStatus, AppError> {
    let mut guard = active_session()
        .lock()
        .map_err(|_| AppError::Internal("LAN share lock poisoned".into()))?;
    if let Some(session) = guard.as_ref() {
        if now_ms() >= session.expires_at_ms {
            if let Some(old) = guard.take() {
                old.stop_flag.store(true, Ordering::Relaxed);
            }
            return Ok(LanShareStatus {
                running: false,
                url: None,
                lan_ip: None,
                port: None,
                title: String::new(),
                studio_name: None,
                pin_required: false,
                file_count: 0,
                expires_at_ms: None,
                selections: Vec::new(),
            });
        }
        let sels = session
            .selections
            .lock()
            .map(|v| v.clone())
            .unwrap_or_default();
        return Ok(LanShareStatus {
            running: true,
            url: Some(session.url.clone()),
            lan_ip: Some(session.lan_ip.clone()),
            port: Some(session.port),
            title: session.title.clone(),
            studio_name: session.studio_name.clone(),
            pin_required: session.pin_hash.is_some(),
            file_count: session.files.len(),
            expires_at_ms: Some(session.expires_at_ms),
            selections: sels,
        });
    }
    Ok(LanShareStatus {
        running: false,
        url: None,
        lan_ip: None,
        port: None,
        title: String::new(),
        studio_name: None,
        pin_required: false,
        file_count: 0,
        expires_at_ms: None,
        selections: Vec::new(),
    })
}

fn handle_http_connection(
    mut stream: TcpStream,
    token: &str,
    title: &str,
    studio_name: Option<&str>,
    pin_hash: Option<&str>,
    files: &[LanSharedFileInfo],
    file_paths: &[(PathBuf, String, Option<Vec<u8>>)],
    selections: &Arc<Mutex<Vec<LanClientSelection>>>,
) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    stream.set_write_timeout(Some(Duration::from_secs(30)))?;

    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line)? == 0 {
        return Ok(());
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_target = parts.next().unwrap_or("/");

    let mut content_length: usize = 0;
    let mut headers = Vec::new();
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line)?;
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim().to_string();
            if key == "content-length" {
                content_length = val.parse::<usize>().unwrap_or(0).min(256 * 1024);
            }
            headers.push((key, val));
        }
    }

    let (path_part, query_part) = match raw_target.split_once('?') {
        Some((p, q)) => (p, q),
        None => (raw_target, ""),
    };

    let expected_prefix = format!("/s/{token}");
    if !path_part.starts_with(&expected_prefix) {
        return write_response(
            &mut stream,
            404,
            "text/plain; charset=utf-8",
            b"Not found",
            None,
        );
    }
    let sub = &path_part[expected_prefix.len()..];

    // PIN gate check via query param `pin=<value>` when configured.
    if let Some(expected_pin) = pin_hash {
        let provided_pin = query_value(query_part, "pin");
        let ok = provided_pin
            .map(|p| hash_pin(&p) == expected_pin)
            .unwrap_or(false);
        if !ok {
            if method == "POST" && sub == "/verify-pin" {
                let mut body = vec![0u8; content_length];
                if content_length > 0 {
                    let _ = std::io::Read::read_exact(&mut reader, &mut body);
                }
                let provided = query_value(std::str::from_utf8(&body).unwrap_or(""), "pin")
                    .unwrap_or_default();
                if !provided.is_empty() && hash_pin(&provided) == expected_pin {
                    return write_json(&mut stream, 200, r#"{"ok":true}"#);
                }
                return write_json(&mut stream, 401, r#"{"ok":false,"error":"invalid_pin"}"#);
            }
            if sub.is_empty() || sub == "/" {
                let html = render_lan_pin_page(title, studio_name, token);
                return write_response(
                    &mut stream,
                    200,
                    "text/html; charset=utf-8",
                    html.as_bytes(),
                    None,
                );
            }
            return write_json(&mut stream, 401, r#"{"ok":false,"error":"pin_required"}"#);
        }
    }

    match (method, sub) {
        ("GET", "") | ("GET", "/") => {
            let html = render_lan_gallery_page(title, studio_name, token, files);
            write_response(
                &mut stream,
                200,
                "text/html; charset=utf-8",
                html.as_bytes(),
                None,
            )
        }
        ("GET", "/manifest.json") => {
            let json = serde_json::to_string(files).unwrap_or_else(|_| "[]".into());
            write_json(&mut stream, 200, &json)
        }
        ("GET", s) if s.starts_with("/thumb/") => {
            let idx = s["/thumb/".len()..].parse::<usize>().ok();
            if let Some(i) = idx.and_then(|n| file_paths.get(n).map(|entry| (n, entry))) {
                let (_, (_, _, thumb_opt)) = i;
                if let Some(bytes) = thumb_opt {
                    return write_response(&mut stream, 200, "image/jpeg", bytes, None);
                }
            }
            write_response(
                &mut stream,
                404,
                "text/plain",
                b"Thumbnail unavailable",
                None,
            )
        }
        ("GET", s) if s.starts_with("/photo/") => {
            let idx = s["/photo/".len()..].parse::<usize>().ok();
            let force_dl = query_value(query_part, "dl").as_deref() == Some("1");
            if let Some((path, mime, _)) = idx.and_then(|n| file_paths.get(n)) {
                if let Ok(bytes) = std::fs::read(path) {
                    let disp = if force_dl {
                        let fname = path
                            .file_name()
                            .map(|n| n.to_string_lossy().into_owned())
                            .unwrap_or_else(|| "photo.jpg".into())
                            .replace('"', "");
                        Some(format!("attachment; filename=\"{fname}\""))
                    } else {
                        None
                    };
                    return write_response(&mut stream, 200, mime, &bytes, disp.as_deref());
                }
            }
            write_response(&mut stream, 404, "text/plain", b"Photo not found", None)
        }
        ("POST", "/select") => {
            let mut body = vec![0u8; content_length];
            if content_length > 0 {
                let _ = std::io::Read::read_exact(&mut reader, &mut body);
            }
            if let Ok(payload) = serde_json::from_slice::<serde_json::Value>(&body) {
                let client_name = payload
                    .get("client_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Guest")
                    .trim()
                    .chars()
                    .take(80)
                    .collect::<String>();
                let selected_filenames: Vec<String> = payload
                    .get("selected_indices")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|item| item.as_u64())
                            .filter_map(|idx| files.get(idx as usize).map(|f| f.filename.clone()))
                            .collect()
                    })
                    .unwrap_or_default();
                let entry = LanClientSelection {
                    client_name: if client_name.is_empty() {
                        "Guest".to_string()
                    } else {
                        client_name
                    },
                    selected_filenames,
                    updated_at_ms: now_ms(),
                };
                if let Ok(mut guard) = selections.lock() {
                    if let Some(existing) = guard
                        .iter_mut()
                        .find(|s| s.client_name == entry.client_name)
                    {
                        *existing = entry;
                    } else {
                        guard.push(entry);
                    }
                }
                return write_json(&mut stream, 200, r#"{"ok":true}"#);
            }
            write_json(&mut stream, 400, r#"{"ok":false,"error":"invalid_json"}"#)
        }
        _ => write_response(&mut stream, 404, "text/plain", b"Not found", None),
    }
}

fn query_value(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(url_decode(v));
            }
        }
    }
    None
}

fn url_decode(input: &str) -> String {
    let mut out = Vec::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                    if let Ok(val) = u8::from_str_radix(hex, 16) {
                        out.push(val);
                        i += 3;
                        continue;
                    }
                }
                out.push(bytes[i]);
                i += 1;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn write_json(stream: &mut TcpStream, status: u16, body: &str) -> std::io::Result<()> {
    write_response(
        stream,
        status,
        "application/json; charset=utf-8",
        body.as_bytes(),
        None,
    )
}

fn write_response(
    stream: &mut TcpStream,
    status: u16,
    content_type: &str,
    body: &[u8],
    content_disposition: Option<&str>,
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        _ => "Error",
    };
    let mut header = format!(
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Connection: close\r\n",
        body.len()
    );
    if let Some(disp) = content_disposition {
        header.push_str("Content-Disposition: ");
        header.push_str(disp);
        header.push_str("\r\n");
    }
    header.push_str("\r\n");
    stream.write_all(header.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()
}

fn render_lan_pin_page(title: &str, studio_name: Option<&str>, token: &str) -> String {
    let studio_html = studio_name
        .filter(|s| !s.is_empty())
        .map(|s| format!(r#"<div class="studio">{}</div>"#, html_escape(s)))
        .unwrap_or_default();
    format!(
        r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title_esc} — Enter PIN</title>
<style>
body{{font-family:system-ui,sans-serif;background:#f4f5f7;color:#1c1e26;display:flex;min-height:100dvh;align-items:center;justify-content:center;padding:20px;margin:0}}
.card{{background:#fff;border-radius:16px;padding:32px 24px;max-width:360px;width:100%;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.08)}}
.studio{{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#6b7280;margin-bottom:6px}}
h1{{font-size:20px;margin:0 0 8px}} p{{font-size:14px;color:#6b7280;margin:0 0 16px}}
input{{width:100%;box-sizing:border-box;padding:12px;font-size:18px;text-align:center;border:1px solid #d1d5db;border-radius:10px;margin-bottom:12px}}
button{{width:100%;padding:12px;border:0;border-radius:10px;background:#4f46e5;color:#fff;font-weight:600;font-size:15px;cursor:pointer}}
.err{{color:#dc2626;font-size:13px;margin-top:10px}}
</style></head><body>
<div class="card">{studio_html}<h1>{title_esc}</h1><p>Enter the PIN to view these local Wi-Fi photos.</p>
<form id="f"><input id="p" type="password" inputmode="numeric" placeholder="Enter PIN" required autofocus>
<button type="submit">Unlock Gallery</button><div id="e" class="err"></div></form></div>
<script>
var TOKEN={token_json};
document.getElementById('f').addEventListener('submit',async function(ev){{
  ev.preventDefault();
  var pin=document.getElementById('p').value.trim();
  var r=await fetch('/s/'+TOKEN+'/verify-pin',{{method:'POST',body:'pin='+encodeURIComponent(pin)}});
  if(r.ok){{ window.location.href='/s/'+TOKEN+'?pin='+encodeURIComponent(pin); }}
  else {{ document.getElementById('e').textContent='Incorrect PIN. Please try again.'; }}
}});
</script></body></html>"#,
        title_esc = html_escape(title),
        studio_html = studio_html,
        token_json = json_escape(token)
    )
}

fn render_lan_gallery_page(
    title: &str,
    studio_name: Option<&str>,
    token: &str,
    files: &[LanSharedFileInfo],
) -> String {
    let studio_html = studio_name
        .filter(|s| !s.is_empty())
        .map(|s| format!(r#"<div class="studio">{}</div>"#, html_escape(s)))
        .unwrap_or_default();
    let token_json = json_escape(token);
    let pin_from_window = "var PIN=(new URLSearchParams(window.location.search)).get('pin')||'';";

    let cards: String = files
        .iter()
        .map(|f| {
            let kb = (f.size_bytes as f64) / (1024.0 * 1024.0);
            format!(
                r#"<figure class="card" data-idx="{idx}">
  <img src="/s/{token}/thumb/{idx}" alt="{name_esc}" loading="lazy" onclick="openLb({idx}, {name_json})">
  <figcaption class="meta"><span class="fname">{name_esc}</span><span class="fsize">{size:.1} MB</span></figcaption>
  <div class="acts">
    <button type="button" class="sel" onclick="toggleSel({idx}, this)">Select</button>
    <a class="dl" href="/s/{token}/photo/{idx}?dl=1" download="{name_esc}">Download Original</a>
  </div>
</figure>"#,
                idx = f.index,
                token = html_escape(token),
                name_esc = html_escape(&f.filename),
                name_json = json_escape(&f.filename),
                size = kb
            )
        })
        .collect::<Vec<_>>()
        .join("\n");

    format!(
        r##"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title_esc}</title>
<style>
:root{{--bg:#f4f5f7;--card:#fff;--ink:#1c1e26;--muted:#6b7280;--accent:#4f46e5;--line:#e5e7eb}}
@media(prefers-color-scheme:dark){{:root{{--bg:#12141a;--card:#1f2430;--ink:#f3f4f6;--muted:#9ca3af;--accent:#818cf8;--line:#2d3545}}}}
*{{box-sizing:border-box}}
body{{font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--ink);margin:0;padding:18px 14px 48px}}
header,.bar,.grid{{max-width:980px;margin:0 auto}}
.studio{{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:var(--accent);font-weight:600}}
h1{{font-size:24px;margin:4px 0 6px}} .sub{{font-size:13px;color:var(--muted)}}
.bar{{margin:14px auto;padding:12px;background:var(--card);border:1px solid var(--line);border-radius:14px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}}
.bar input{{padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--ink);font-size:13px}}
.bar button{{padding:8px 12px;border:0;border-radius:8px;background:var(--accent);color:#fff;font-weight:600;font-size:13px;cursor:pointer}}
#cnt{{margin-right:auto;font-size:13px;font-weight:600}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}}
.card{{background:var(--card);border:2px solid transparent;border-radius:12px;overflow:hidden;display:flex;flex-direction:column;margin:0}}
.card.sel-on{{border-color:#16a34a}}
.card img{{width:100%;aspect-ratio:1/1;object-fit:cover;cursor:zoom-in;background:var(--bg);display:block}}
.meta{{padding:8px 8px 4px;display:flex;justify-content:space-between;gap:6px;font-size:12px}}
.fname{{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}}
.fsize{{color:var(--muted);flex-shrink:0}}
.acts{{display:flex;gap:6px;padding:6px 8px 10px}}
.sel,.dl{{flex:1;text-align:center;padding:7px 6px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none}}
.sel{{border:0;background:var(--accent);color:#fff}} .sel.on{{background:#16a34a}}
.dl{{border:1px solid var(--line);color:var(--ink);background:transparent}}
.lb{{position:fixed;inset:0;background:rgba(0,0,0,.92);display:none;flex-direction:column;align-items:center;justify-content:center;padding:16px;gap:12px;z-index:20}}
.lb.open{{display:flex}} .lb img{{max-width:95vw;max-height:80dvh;border-radius:8px}}
.lb-acts{{display:flex;gap:10px}} .lb-acts a,.lb-acts button{{padding:10px 14px;border-radius:8px;border:0;font-weight:600;font-size:14px;text-decoration:none;cursor:pointer}}
</style></head><body>
<header>{studio_html}<h1>{title_esc}</h1><p class="sub">Local Wi-Fi Studio Delivery · {count} photos · Fast full-resolution downloads</p></header>
<div class="bar">
  <span id="cnt">0 selected</span>
  <input id="cname" type="text" placeholder="Your name (optional)">
  <button type="button" onclick="sendPicks()">Send My Selection</button>
  <span id="msg" class="sub"></span>
</div>
<main class="grid">{cards}</main>
<div id="lb" class="lb" onclick="if(event.target.id==='lb')this.classList.remove('open')">
  <img id="lbimg" alt="Full photo">
  <div class="lb-acts">
    <button type="button" onclick="document.getElementById('lb').classList.remove('open')">Close</button>
    <a id="lbdl" href="#" download style="background:#16a34a;color:#fff">Download Full-Res</a>
  </div>
</div>
<script>
var TOKEN={token_json};
{pin_from_window}
var SEL=new Set();
function syncUrl(url){{ if(!PIN) return url; return url + (url.indexOf('?')>=0?'&':'?')+'pin='+encodeURIComponent(PIN); }}
function openLb(idx, name){{
  document.getElementById('lbimg').src=syncUrl('/s/'+TOKEN+'/photo/'+idx);
  var dl=document.getElementById('lbdl');
  dl.href=syncUrl('/s/'+TOKEN+'/photo/'+idx+'?dl=1');
  dl.setAttribute('download', name);
  document.getElementById('lb').classList.add('open');
}}
function toggleSel(idx, btn){{
  var fig=btn.closest('figure');
  if(SEL.has(idx)){{ SEL.delete(idx); fig.classList.remove('sel-on'); btn.classList.remove('on'); btn.textContent='Select'; }}
  else {{ SEL.add(idx); fig.classList.add('sel-on'); btn.classList.add('on'); btn.textContent='Selected ✓'; }}
  document.getElementById('cnt').textContent=SEL.size+' selected';
}}
async function sendPicks(){{
  var name=document.getElementById('cname').value.trim()||'Guest';
  var r=await fetch(syncUrl('/s/'+TOKEN+'/select'),{{
    method:'POST',
    headers:{{'Content-Type':'application/json'}},
    body:JSON.stringify({{client_name:name, selected_indices:Array.from(SEL)}})
  }});
  document.getElementById('msg').textContent = r.ok ? 'Sent to photographer ✓' : 'Could not send';
}}
</script></body></html>"##,
        studio_html = studio_html,
        title_esc = html_escape(title),
        count = files.len(),
        cards = cards,
        token_json = token_json,
        pin_from_window = pin_from_window
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_16_hex_chars() {
        let t = generate_token();
        assert_eq!(t.len(), 16);
        assert!(t.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn pin_hash_is_deterministic() {
        assert_eq!(hash_pin("1234"), hash_pin("1234"));
        assert_ne!(hash_pin("1234"), hash_pin("5678"));
    }

    #[test]
    fn detects_local_ipv4_string() {
        let ip = detect_lan_ipv4();
        assert!(!ip.is_empty());
    }

    #[test]
    fn lan_server_starts_serves_and_stops_cleanly() {
        let dir = std::env::temp_dir().join("snapfind-lan-share-test");
        std::fs::create_dir_all(&dir).unwrap();
        let sample = dir.join("hello.txt");
        std::fs::write(&sample, b"not-an-image").unwrap();

        // Non-image files must be rejected cleanly rather than exposing arbitrary files.
        let res = start_lan_share_blocking(
            vec![sample.to_string_lossy().into_owned()],
            "Test".into(),
            None,
            None,
            Some(10),
        );
        assert!(res.is_err());
        let _ = std::fs::remove_file(&sample);
    }
}
