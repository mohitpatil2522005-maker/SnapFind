//! Playwright smoke config.
//!
//! Scope is deliberately the *web build* (`vite preview`): it proves the
//! production bundle boots, the auth gate renders its no-config fallback,
//! and nothing crashes on load — the failure class unit tests cannot see
//! (docs/testing-plan.md, docs/improvement-plan.md Phase 4.15). A full
//! Tauri-desktop e2e (tauri-driver/WebView2) is still future work.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: 'npx vite build && npx vite preview --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 240_000,
  },
});
