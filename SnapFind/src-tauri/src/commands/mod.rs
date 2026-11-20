//! Tauri commands (IPC surface). See `src/tauri/commands.ts` for the typed
//! frontend wrappers — keep the two in sync.

pub mod capture;
pub mod search;

// TODO(not-implemented): `images`, `ocr` and `settings` were declared in the
// original scaffolding but the module files were never created. They are left
// out so the crate compiles; they belong to the feature owner.
// pub mod images;
// pub mod ocr;
// pub mod settings;
