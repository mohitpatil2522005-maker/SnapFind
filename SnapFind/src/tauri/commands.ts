//! Typed wrappers around Tauri `invoke()` (AGENTS.md: all IPC goes through
//! `src/tauri/commands.ts`). Arguments are camelCase on the wire.
//!
//! This module is the stable public facade. The command wrappers live in
//! domain modules under `src/tauri/commands/` so the IPC surface stays easy to
//! navigate without changing any import sites or mocks.

export * from './commands/android';
export * from './commands/capture';
export * from './commands/images';
export * from './commands/library';
export * from './commands/qr';
export * from './commands/search';
export * from './commands/semantic';
export * from './commands/settings';
export * from './commands/visual';
