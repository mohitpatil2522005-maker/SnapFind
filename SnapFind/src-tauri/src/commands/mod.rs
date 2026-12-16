//! Tauri commands (IPC surface). See `src/tauri/commands.ts` for the typed
//! frontend wrappers — keep the two in sync.

pub mod android_library;
pub mod app;
pub mod auth;
pub mod backup;
pub mod capture;
pub mod collections;
pub mod external;
pub mod faces;
pub mod images;
pub mod local_clip;
pub mod local_meaning;
pub mod models;
pub mod ocr;
pub mod qr;
pub mod search;
pub mod semantic;
pub mod settings;
pub mod share;
pub mod sync;
pub mod tags;
pub mod telemetry;
pub mod visual;
