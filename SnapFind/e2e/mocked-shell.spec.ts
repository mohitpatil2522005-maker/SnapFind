//! Desktop-shell flow against the production web bundle with a mocked Tauri
//! IPC bridge injected before boot.
//!
//! The smoke and accessibility specs cover the no-Tauri browser fallback (the
//! launch gate). This spec crosses the gate into the real app shell: local-only
//! entry, onboarding, the empty library, search, and in-app settings - all
//! driven through the same `window.__TAURI_INTERNALS__` contract the Rust
//! backend exposes, with no network and no real database.

import { expect, test, type Page } from '@playwright/test';

async function installMockIpc(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const mock = {
      settings: {} as Record<string, string>,
      calls: [] as string[],
      unhandled: [] as string[],
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__snapfindMock = mock;
    mock.settings.model_setup_done = 'true';

    let nextCallback = 1;
    let nextEventId = 1;
    const callbacks = new Map<number, () => void>();
    const listeners = new Map<number, string>();

    const ok = (value: unknown) => Promise.resolve(value);
    const modelStatus = (args: { modelId?: string }) => ({
      id: args?.modelId ?? '',
      displayName: '',
      totalBytes: 0,
      downloadedBytes: 0,
      installed: false,
      sourceUrl: null,
      downloadUrl: null,
      files: [],
      license: '',
      downloadAvailable: false,
    });

    const handlers: Record<string, (args: Record<string, unknown>) => unknown> = {
      'plugin:event|listen': (args) => {
        const eventId = nextEventId++;
        listeners.set(eventId, String(args.event ?? ''));
        return eventId;
      },
      'plugin:event|unlisten': () => null,
      'plugin:event|emit': () => null,
      'plugin:event|emit_to': () => null,
      'plugin:app|version': () => '0.1.0-mock',
      'plugin:window|set_title': () => null,
      'plugin:window|set_focus': () => null,
      'plugin:window|show': () => null,
      'plugin:window|unminimize': () => null,
      'plugin:window|get_all_windows': () => ['main'],
      'plugin:dialog|open': () => null,

      get_auth_config: () => ({ configured: false, url: null, anonKey: null }),
      get_settings: () => ({ ...mock.settings }),
      set_setting: (args) => {
        mock.settings[String(args.key)] = String(args.value);
        return null;
      },
      local_session: () => null,
      local_logout: () => null,
      get_app_lock_status: () => ({ configured: false, timeoutMinutes: 5 }),

      get_stats: () => ({
        totalImages: 0,
        ocrDone: 0,
        ocrPending: 0,
        ocrFailed: 0,
        avgConfidence: null,
      }),
      get_thumbnail_cache_stats: () => ({ files: 0, bytes: 0 }),
      list_search_folders: () => [],
      list_images: () => [],
      get_face_status: () => ({
        enabled: false,
        threshold: 0.45,
        totalImages: 0,
        scannedImages: 0,
        pendingImages: 0,
        faces: 0,
        people: 0,
      }),
      face_models_status: () => ({
        ready: false,
        detector: {
          kind: 'detector',
          installed: false,
          bytes: 0,
          expectedBytes: 1,
          license: 'MIT',
          sourceUrl: 'https://example.com/detector.onnx',
        },
        recognizer: {
          kind: 'recognizer',
          installed: false,
          bytes: 0,
          expectedBytes: 1,
          license: 'MIT',
          sourceUrl: 'https://example.com/recognizer.onnx',
        },
      }),
      get_capture_settings: () => ({
        enabled: false,
        watchEnabled: false,
        smartCaptureEnabled: false,
        hotkey: 'CmdOrCtrl+Shift+F',
        watchedFolders: [],
        maxSuggestions: 3,
      }),
      get_queue_status: () => ({
        pending: 0,
        processing: 0,
        done: 0,
        failed: 0,
        isRunning: false,
        isPaused: false,
      }),
      get_ocr_failures: () => [],
      list_tags: () => [],
      get_model_status: modelStatus,
      list_models: () => [],
      get_ocr_language_suggestions: () => ['eng'],
      get_supported_locales: () => [],
      get_app_paths: () => ({ dataDir: 'C:/mock/data', logFile: 'C:/mock/data/snapfind.log' }),
      db_encryption_available: () => false,
      db_passphrase_configured: () => false,
      get_sync_status: () => ({
        enabled: false,
        mode: '',
        endpointConfigured: false,
        tokenConfigured: false,
        configured: false,
      }),
      get_semantic_status: () => ({
        enabled: false,
        keyConfigured: false,
        meaningEnabled: false,
        visualEnabled: false,
        indexed: 0,
        total: 0,
        failed: 0,
        running: false,
        paused: false,
      }),
      search_images: (args) => ({
        results: [],
        nextCursor: null,
        query: String((args.query as { text?: string } | undefined)?.text ?? ''),
        semantic: false,
        reranked: false,
      }),
      record_telemetry_event: () => null,
      record_crash_report: () => null,
    };

    function invoke(command: string, args: Record<string, unknown> = {}) {
      mock.calls.push(command);
      const handler = handlers[command];
      if (!handler) {
        mock.unhandled.push(command);
        return Promise.reject(new Error(`mock IPC: unhandled command ${command}`));
      }
      try {
        return ok(handler(args ?? {}));
      } catch (error) {
        return Promise.reject(error);
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__TAURI_INTERNALS__ = {
      invoke,
      transformCallback(callback: () => void) {
        const id = nextCallback++;
        callbacks.set(id, callback);
        return id;
      },
      unregisterCallback(id: number) {
        callbacks.delete(id);
      },
      convertFileSrc(path: string) {
        return path;
      },
      metadata: {
        currentWindow: { label: 'main' },
        currentWebview: { label: 'main', windowLabel: 'main' },
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener(_event: string, eventId: number) {
        listeners.delete(eventId);
      },
    };
  });
}

async function axeViolations(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  return page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const axe = (window as any).axe;
    const result = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    return result.violations.flatMap(
      (v: { id: string; nodes: Array<{ target: string[]; failureSummary?: string }> }) =>
        v.nodes.map(
          (node) =>
            `${v.id} @ ${node.target.join(' ')}: ${(node.failureSummary ?? '').replace(/\n/g, ' | ')}`,
        ),
    );
  });
}

test('local-only entry reaches onboarding, empty library, search and settings', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await installMockIpc(page);
  await page.goto('/');

  // 1. Launch gate: cloud sign-in is not configured, local-only path is offered.
  await expect(page.getByText('Cloud sign-in is not configured')).toBeVisible();
  await page.getByRole('button', { name: 'Use SnapFind without an account' }).click();

  // 2. First-run onboarding appears over the unlocked shell and can be skipped.
  const onboarding = page.getByTestId('onboarding-flow');
  await expect(onboarding).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Welcome to SnapFind' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(onboarding).toHaveCount(0);

  // 3. Empty library shell.
  await expect(page.getByRole('heading', { name: 'PhotoText Search' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Find any photo by the text inside it' }),
  ).toBeVisible();
  await expect(page.getByText('Local Index Ready')).toBeVisible();

  const storage = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (window as any).__snapfindMock.settings as Record<string, string>;
  });
  expect(storage.auth_local_only).toBe('true');
  expect(storage.onboarding_completed).toBe('true');

  // 4. Search view: submit a query through the mocked IPC and show the empty result.
  const primaryNav = page.locator('aside[aria-label="Primary navigation"]');
  await primaryNav.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Search Library' })).toBeVisible();
  const searchBox = page.getByRole('searchbox', { name: 'Search text in images' });
  await searchBox.fill('receipt');
  await searchBox.press('Enter');
  await expect(page.getByText('No images matched your search.')).toBeVisible();

  // 5. Settings: hub, then a section, then back to the hub.
  await primaryNav.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await expect(page.getByTestId('inapp-settings-hub')).toBeVisible();

  const settingsView = page.getByTestId('inapp-settings-view');
  const settingsNav = settingsView.locator('aside');
  await settingsNav.getByRole('button', { name: 'Language & region' }).click();
  await expect(page.getByRole('heading', { name: 'Language & region' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Interface language' })).toBeVisible();
  await expect(settingsView.getByRole('radiogroup', { name: 'Interface language' })).toBeVisible();

  await settingsNav.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByTestId('inapp-settings-hub')).toBeVisible();

  expect(pageErrors, `uncaught page errors: ${pageErrors.join('; ')}`).toEqual([]);
  const unhandled = await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return ((window as any).__snapfindMock.unhandled as string[]).slice();
  });
  expect(unhandled, `unhandled IPC commands: ${unhandled.join(', ')}`).toEqual([]);
});

test('unlocked library shell has no axe violations', async ({ page }) => {
  await installMockIpc(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Use SnapFind without an account' }).click();
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(
    page.getByRole('heading', { name: 'Find any photo by the text inside it' }),
  ).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});
