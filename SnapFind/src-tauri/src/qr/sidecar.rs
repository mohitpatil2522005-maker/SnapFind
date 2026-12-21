//! Spawns the AlterSend Node.js sidecar and bridges it over NDJSON on
//! stdin/stdout.
//!
//! The sidecar is a separate process (built independently, bundled as the
//! `snapfind-qr-sidecar` external binary). Rust speaks one JSON object per
//! line:
//!
//! ```text
//! host     -> {"id":"1","method":"host","args":{}}
//! sidecar -> {"kind":"reply","id":"1","ok":true,"data":{...}}
//! sidecar -> {"kind":"event","event":{"type":"status","state":"peer-connected"}}
//! sidecar -> {"kind":"log","level":"info","message":"..."}
//! ```
//!
//! Malformed stdout lines are ignored (logged at debug); stderr is captured at
//! warn. Requests carry a 30 s per-method timeout so a wedged sidecar cannot
//! hang a command forever.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStderr, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde_json::Value;
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use crate::error::AppError;

/// Name of the bundled external binary (and its debug-mode resource fallback).
const SIDECAR_RESOURCE_NAME: &str = "snapfind-qr-sidecar";

/// Time a single request may wait for its reply before it is failed.
const CALL_TIMEOUT: Duration = Duration::from_secs(30);

/// Event name emitted to the webview for sidecar `event` messages.
const QR_SHARE_EVENT: &str = "qr-share-event";

/// NDJSON wire codec, isolated so the encode/decode paths are unit-testable
/// without a child process.
pub(crate) mod codec {
    use serde::{Deserialize, Serialize};
    use serde_json::Value;

    /// One host -> sidecar request line.
    #[derive(Debug, Clone, Serialize)]
    pub struct Request {
        pub id: String,
        pub method: String,
        pub args: Value,
    }

    impl Request {
        /// Encode one request as a single NDJSON line.
        pub fn encode(id: &str, method: &str, args: &Value) -> String {
            serde_json::to_string(&Request {
                id: id.to_string(),
                method: method.to_string(),
                args: args.clone(),
            })
            .expect("request serialization cannot fail")
        }
    }

    /// Error object carried by a failed reply.
    #[derive(Debug, Clone, Deserialize)]
    pub struct ReplyError {
        pub code: String,
        pub message: String,
    }

    /// `kind: "reply"` message.
    #[derive(Debug, Clone, Deserialize)]
    pub struct Reply {
        pub id: Option<String>,
        pub ok: bool,
        #[serde(default)]
        pub data: Option<Value>,
        #[serde(default)]
        pub error: Option<ReplyError>,
    }

    /// `kind: "event"` message; the payload is forwarded verbatim.
    #[derive(Debug, Clone, Deserialize)]
    pub struct EventMessage {
        pub event: Value,
    }

    /// `kind: "log"` message.
    #[derive(Debug, Clone, Deserialize)]
    pub struct LogMessage {
        #[serde(default)]
        pub level: Option<String>,
        #[serde(default)]
        pub message: Option<String>,
    }

    /// A parsed sidecar stdout line.
    #[derive(Debug, Clone, Deserialize)]
    #[serde(tag = "kind", rename_all = "lowercase")]
    pub enum Message {
        Reply(Reply),
        Event(EventMessage),
        Log(LogMessage),
    }

    impl Message {
        /// Parse one line; any non-JSON or unknown-kind line is an error and is
        /// logged at debug and ignored by the caller.
        pub fn parse(line: &str) -> Result<Self, serde_json::Error> {
            serde_json::from_str(line)
        }
    }
}

/// A handle to the running sidecar. Cloning shares the same child process.
#[derive(Clone)]
pub struct Sidecar {
    inner: Arc<SidecarInner>,
}

struct SidecarInner {
    app: AppHandle,
    child: Mutex<Child>,
    stdin: Mutex<std::process::ChildStdin>,
    pending: Mutex<HashMap<String, std::sync::mpsc::Sender<Result<Value, String>>>>,
}

/// Process-wide singleton registry for the lazily spawned sidecar.
struct SidecarRegistry(Mutex<Option<Arc<Mutex<Sidecar>>>>);

static REGISTRY: OnceLock<SidecarRegistry> = OnceLock::new();

fn registry() -> &'static SidecarRegistry {
    REGISTRY.get_or_init(|| SidecarRegistry(Mutex::new(None)))
}

impl SidecarRegistry {
    fn get(&self) -> Option<Arc<Mutex<Sidecar>>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    fn set(&self, sidecar: Arc<Mutex<Sidecar>>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(sidecar);
    }

    fn clear(&self) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

impl Sidecar {
    /// Spawn the sidecar. Idempotent: a second call returns the running
    /// instance.
    pub fn spawn(app: AppHandle, exe: PathBuf) -> Result<Arc<Mutex<Sidecar>>, AppError> {
        if let Some(existing) = registry().get() {
            return Ok(existing);
        }

        let mut command = sidecar_command(&exe);
        let mut child = command.spawn().map_err(|err| {
            AppError::Io(format!(
                "failed to start QR sidecar {}: {err}",
                exe.display()
            ))
        })?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| AppError::Io("QR sidecar stdin unavailable".into()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| AppError::Io("QR sidecar stdout unavailable".into()))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| AppError::Io("QR sidecar stderr unavailable".into()))?;

        let inner = Arc::new(SidecarInner {
            app,
            child: Mutex::new(child),
            stdin: Mutex::new(stdin),
            pending: Mutex::new(HashMap::new()),
        });

        let stdout_inner = inner.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            run_stdout_reader(stdout_inner, stdout);
        });
        let _ = tauri::async_runtime::spawn_blocking(move || {
            run_stderr_reader(stderr);
        });

        let sidecar = Arc::new(Mutex::new(Sidecar { inner }));
        registry().set(sidecar.clone());
        tracing::info!("QR sidecar started: {}", exe.display());
        Ok(sidecar)
    }

    /// Send a request and await its reply. `CALL_TIMEOUT` guards a dead or
    /// wedged sidecar.
    pub async fn call(&self, method: &str, args: Value) -> Result<Value, AppError> {
        if !self.is_alive() {
            return Err(AppError::Internal("QR sidecar is not running".into()));
        }

        let id = Uuid::new_v4().to_string();
        let (tx, rx) = std::sync::mpsc::channel();
        self.inner
            .pending
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id.clone(), tx);

        let line = codec::Request::encode(&id, method, &args);
        let write_inner = self.inner.clone();
        let write_result = tauri::async_runtime::spawn_blocking(move || {
            let mut stdin = write_inner.stdin.lock().unwrap_or_else(|e| e.into_inner());
            stdin.write_all(line.as_bytes()).and_then(|_| stdin.flush())
        })
        .await;

        match write_result {
            Ok(Ok(())) => {}
            Ok(Err(err)) => {
                self.inner
                    .pending
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&id);
                return Err(AppError::Internal(format!(
                    "QR sidecar is not running: {err}"
                )));
            }
            Err(join_err) => {
                self.inner
                    .pending
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&id);
                return Err(AppError::Internal(format!(
                    "QR sidecar write task failed: {join_err}"
                )));
            }
        }

        let reply =
            tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(CALL_TIMEOUT)).await;

        match reply {
            Ok(Ok(Ok(value))) => Ok(value),
            Ok(Ok(Err(message))) => Err(AppError::Internal(message)),
            Ok(Err(_timeout)) => {
                self.inner
                    .pending
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&id);
                Err(AppError::Internal(format!(
                    "QR sidecar did not answer {method} within 30s"
                )))
            }
            Err(join_err) => {
                self.inner
                    .pending
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&id);
                Err(AppError::Internal(format!(
                    "QR sidecar reply task failed: {join_err}"
                )))
            }
        }
    }

    /// Terminate the child and fail every pending request.
    pub fn shutdown(&self) {
        {
            let mut child = self.inner.child.lock().unwrap_or_else(|e| e.into_inner());
            let _ = child.kill();
            let _ = child.wait();
        }
        fail_all_pending(&self.inner, "QR sidecar is not running");
        tracing::warn!("QR sidecar shut down");
    }

    /// `true` while the child process is still running.
    fn is_alive(&self) -> bool {
        match self
            .inner
            .child
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .try_wait()
        {
            Ok(None) => true,
            _ => false,
        }
    }
}

/// Return a handle to the sidecar, spawning it lazily on first use. A dead
/// instance is discarded and respawned.
pub fn get_sidecar(app: &AppHandle) -> Result<Sidecar, AppError> {
    if let Some(existing) = registry().get() {
        let guard = existing.lock().unwrap_or_else(|e| e.into_inner());
        if guard.is_alive() {
            return Ok(guard.clone());
        }
        drop(guard);
        // Reap the dead child before respawning.
        existing
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .shutdown();
        registry().clear();
    }

    let exe = resolve_sidecar_executable(app)?;
    let spawned = Sidecar::spawn(app.clone(), exe)?;
    let guard = spawned.lock().unwrap_or_else(|e| e.into_inner());
    Ok(guard.clone())
}

/// Terminate the sidecar child if one was spawned. Called from the Tauri
/// `ExitRequested` handler in lib.rs so the Node process never outlives the
/// app (docs/qr-sharing-integration.md §9.2). Safe when nothing was spawned.
pub fn shutdown_sidecar() {
    let Some(existing) = registry().get() else {
        return;
    };
    registry().clear();
    existing
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .shutdown();
}

/// Resolve the sidecar executable: bundled external binary in release, with a
/// repo-relative `sidecar/dist/index.js` run through `node` as the debug
/// fallback.
fn resolve_sidecar_executable(app: &AppHandle) -> Result<PathBuf, AppError> {
    let candidates: Vec<String> = if cfg!(windows) {
        vec![
            format!("{SIDECAR_RESOURCE_NAME}.exe"),
            SIDECAR_RESOURCE_NAME.to_string(),
            format!("binaries/{SIDECAR_RESOURCE_NAME}.exe"),
            format!("binaries/{SIDECAR_RESOURCE_NAME}"),
        ]
    } else {
        vec![
            SIDECAR_RESOURCE_NAME.to_string(),
            format!("binaries/{SIDECAR_RESOURCE_NAME}"),
        ]
    };

    for relative in &candidates {
        if let Ok(path) = app.path().resolve(relative, BaseDirectory::Resource) {
            if path.exists() {
                return Ok(path);
            }
        }
    }

    #[cfg(debug_assertions)]
    {
        // Debug fallback: the sidecar project is a sibling of `src-tauri`.
        let index = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../sidecar/dist/index.js");
        if index.exists() {
            return Ok(index);
        }
        return Err(AppError::Internal(format!(
            "QR sidecar script is missing: {}",
            index.display()
        )));
    }

    #[cfg(not(debug_assertions))]
    Err(AppError::Internal(
        "QR sidecar binary is missing from app resources".into(),
    ))
}

/// Build the `Command` for the sidecar. A `.js` path runs through `node`;
/// anything else is executed directly.
fn sidecar_command(exe: &Path) -> Command {
    let mut command = if exe.extension().is_some_and(|ext| ext == "js") {
        let mut command = Command::new("node");
        command.arg(exe);
        command
    } else {
        Command::new(exe)
    };

    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: avoid a console window flashing for the sidecar.
        command.creation_flags(0x0800_0000);
    }

    command
}

/// Read sidecar stdout to EOF, dispatching each line. EOF means the process
/// is gone (or will never speak again): fail every pending request.
fn run_stdout_reader(inner: Arc<SidecarInner>, stdout: ChildStdout) {
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();
    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => handle_line(&inner, &line),
            Err(err) => {
                tracing::warn!("QR sidecar stdout read error: {err}");
                break;
            }
        }
    }
    tracing::warn!("QR sidecar stdout closed");
    fail_all_pending(&inner, "QR sidecar is not running");
}

/// Drain sidecar stderr into the log at warn level so a blocked pipe can never
/// deadlock the child.
fn run_stderr_reader(stderr: ChildStderr) {
    let mut reader = BufReader::new(stderr);
    let mut line = String::new();
    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {
                let message = line.trim_end();
                if !message.is_empty() {
                    tracing::warn!(target: "qr_sidecar", "{message}");
                }
            }
            Err(err) => {
                tracing::debug!("QR sidecar stderr read error: {err}");
                break;
            }
        }
    }
}

/// Fail every pending request with `message` (used when the sidecar dies).
fn fail_all_pending(inner: &SidecarInner, message: &str) {
    let failed = inner
        .pending
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .drain()
        .collect::<Vec<_>>();
    for (id, tx) in failed {
        let _ = tx.send(Err(message.to_string()));
        tracing::debug!("failed pending QR request {id}: {message}");
    }
}

/// What to do with one parsed stdout line.
enum LineAction {
    /// Malformed, empty, or unknown message: nothing.
    Ignore,
    /// A reply for the request with this id.
    Dispatch { id: String, reply: codec::Reply },
    /// A sidecar event to forward to the webview.
    Emit(Value),
    /// A log line.
    Log {
        level: Option<String>,
        message: Option<String>,
    },
}

/// Classify a raw stdout line into an action. Parsing failures map to
/// [`LineAction::Ignore`] — a malformed line is never fatal.
fn classify_line(line: &str) -> LineAction {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return LineAction::Ignore;
    }
    match codec::Message::parse(trimmed) {
        Ok(codec::Message::Reply(reply)) => match reply.id.clone() {
            Some(id) => LineAction::Dispatch { id, reply },
            None => LineAction::Ignore,
        },
        Ok(codec::Message::Event(event)) => LineAction::Emit(event.event),
        Ok(codec::Message::Log(log)) => LineAction::Log {
            level: log.level,
            message: log.message,
        },
        Err(_) => LineAction::Ignore,
    }
}

/// Handle one stdout line: dispatch replies to waiters, forward events to the
/// webview, and mirror logs into tracing.
fn handle_line(inner: &SidecarInner, line: &str) {
    match classify_line(line) {
        LineAction::Ignore => {}
        LineAction::Dispatch { id, reply } => {
            let sender = inner
                .pending
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&id);
            match sender {
                Some(tx) => {
                    let result = if reply.ok {
                        reply
                            .data
                            .ok_or_else(|| "QR sidecar reply carried no data".to_string())
                    } else {
                        let message = reply
                            .error
                            .map(|e| format!("{}: {}", e.code, e.message))
                            .unwrap_or_else(|| "unknown sidecar error".to_string());
                        Err(message)
                    };
                    let _ = tx.send(result);
                }
                None => tracing::debug!("no pending request for QR sidecar reply {id}"),
            }
        }
        LineAction::Emit(event) => {
            if let Err(err) = inner.app.emit(QR_SHARE_EVENT, &event) {
                tracing::debug!("failed to emit QR share event: {err}");
            }
        }
        LineAction::Log { level, message } => {
            let level = level.as_deref().unwrap_or("info");
            let message = message.as_deref().unwrap_or_default();
            match level {
                "warn" | "warning" => tracing::warn!(target: "qr_sidecar", "{message}"),
                "error" => tracing::error!(target: "qr_sidecar", "{message}"),
                "debug" => tracing::debug!(target: "qr_sidecar", "{message}"),
                _ => tracing::info!(target: "qr_sidecar", "{message}"),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::codec::Message;
    use super::{LineAction, classify_line};
    use serde_json::json;

    #[test]
    fn request_round_trips_through_ndjson() {
        let line = super::codec::Request::encode(
            "7",
            "shareFiles",
            &json!({"files":[{"path":"C:\\p\\a.jpg","name":"a.jpg"}]}),
        );
        let parsed: serde_json::Value = serde_json::from_str(&line).unwrap();
        assert_eq!(parsed["id"], "7");
        assert_eq!(parsed["method"], "shareFiles");
        assert_eq!(parsed["args"]["files"][0]["path"], r"C:\p\a.jpg");
        assert_eq!(parsed["args"]["files"][0]["name"], "a.jpg");
    }

    #[test]
    fn reply_parse_ok_and_error() {
        let message =
            Message::parse(r#"{"kind":"reply","id":"1","ok":true,"data":{"topic":"abcd"}}"#)
                .unwrap();
        match message {
            Message::Reply(reply) => {
                assert!(reply.ok);
                assert_eq!(reply.data.unwrap()["topic"], "abcd");
            }
            _ => panic!("expected reply"),
        }

        let message = Message::parse(
            r#"{"kind":"reply","id":"2","ok":false,"error":{"code":"BAD_REQUEST","message":"Invalid topic format"}}"#,
        )
        .unwrap();
        match message {
            Message::Reply(reply) => {
                assert!(!reply.ok);
                let error = reply.error.unwrap();
                assert_eq!(error.code, "BAD_REQUEST");
                assert_eq!(error.message, "Invalid topic format");
            }
            _ => panic!("expected reply"),
        }
    }

    #[test]
    fn event_and_log_parse() {
        let message = Message::parse(
            r#"{"kind":"event","event":{"type":"status","state":"peer-connected","peer":"abc"}}"#,
        )
        .unwrap();
        match message {
            Message::Event(event) => {
                assert_eq!(event.event["type"], "status");
                assert_eq!(event.event["state"], "peer-connected");
                assert_eq!(event.event["peer"], "abc");
            }
            _ => panic!("expected event"),
        }

        let message = Message::parse(r#"{"kind":"log","level":"info","message":"ready"}"#).unwrap();
        match message {
            Message::Log(log) => {
                assert_eq!(log.level.unwrap(), "info");
                assert_eq!(log.message.unwrap(), "ready");
            }
            _ => panic!("expected log"),
        }
    }

    #[test]
    fn malformed_lines_are_rejected_not_fatal() {
        assert!(Message::parse("not json").is_err());
        assert!(Message::parse("").is_err());
        assert!(Message::parse(r#"{"kind":"unknown"}"#).is_err());
        assert!(Message::parse(r#"{"kind":"reply","ok":true}"#).is_ok());
    }

    #[test]
    fn classify_ignores_malformed_lines() {
        assert!(matches!(classify_line("not json"), LineAction::Ignore));
        assert!(matches!(classify_line(""), LineAction::Ignore));
        assert!(matches!(
            classify_line(r#"{"kind":"weird"}"#),
            LineAction::Ignore
        ));
        assert!(matches!(
            classify_line(r#"{"kind":"reply"}"#),
            LineAction::Ignore
        ));
        assert!(matches!(
            classify_line(r#"{"kind":"reply","id":null}"#),
            LineAction::Ignore
        ));
    }

    #[test]
    fn classify_extracts_reply_event_and_log() {
        match classify_line(r#"{"kind":"reply","id":"3","ok":true,"data":{"topic":"abcd"}}"#) {
            LineAction::Dispatch { id, reply } => {
                assert_eq!(id, "3");
                assert!(reply.ok);
            }
            _ => panic!("expected dispatch"),
        }

        match classify_line(
            r#"{"kind":"event","event":{"type":"status","state":"peer-connected"}}"#,
        ) {
            LineAction::Emit(event) => assert_eq!(event["state"], "peer-connected"),
            _ => panic!("expected emit"),
        }

        match classify_line(r#"{"kind":"log","level":"warn","message":"slow peer"}"#) {
            LineAction::Log { level, message } => {
                assert_eq!(level.unwrap(), "warn");
                assert_eq!(message.unwrap(), "slow peer");
            }
            _ => panic!("expected log"),
        }
    }
}
