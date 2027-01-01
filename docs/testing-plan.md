---
title: "Testing Plan"
description: "Unit, integration, E2E, performance, accessibility, and visual test strategy for PhotoText Search"
status: partial
last_updated: 2026-11-21
tags: [testing, QA, verification]
---

# Testing Plan

## Table of contents

- [Test Strategy Overview](#test-strategy-overview)
- [Unit Tests (Rust)](#unit-tests-rust)
- [Unit Tests (TypeScript)](#unit-tests-typescript)
- [Integration Tests (Playwright + Tauri)](#integration-tests-playwright-tauri)
- [Mobile (Appium)](#mobile-appium)
- [Performance Benchmarks](#performance-benchmarks)
- [Accessibility Testing](#accessibility-testing)
- [Visual Regression (Chromatic)](#visual-regression-chromatic)
- [Test Data Management](#test-data-management)
- [CI/CD Integration](#cicd-integration)
- [Release Gates](#release-gates)
- [Bug Triage Labels](#bug-triage-labels)

---

| Layer | Tool | Scope | Target Coverage | Installed |
|-------|------|-------|-----------------|-----------|
| Unit (Rust) | `cargo test` + `proptest` | DB, OCR orchestration, hash, image utils | 85% | `cargo test`: yes (278 pass, 1 ignored); `proptest`: example only |
| Unit (TypeScript) | Vitest + React Testing Library | Hooks, components, state, utils | 80% | yes (529 pass, 1 skipped) |
| Integration | Playwright web-build smoke + accessibility + mocked-IPC shell | Boot gate, a11y contrast, keyboard/focus, inline validation, 320px layout, locked→unlocked shell flow | Critical user flows | web smoke + accessibility + mocked-IPC shell: yes (8 tests pass: 2 smoke + 4 accessibility + 2 mocked-IPC shell); native desktop Tauri-driver: no |
| E2E Mobile | Appium + WebdriverIO | Android/iOS native flows | Core flows | no (`test:mobile` is the exit-1 stub) |
| Performance | Custom bench + k6 | Search latency, index throughput | <100ms p95, 500 img/min | no (criterion/k6 not installed) |
| Accessibility | axe-core (unit gate + e2e contrast) + manual | WCAG 2.1 AA | 0 violations | automated: yes (component axe + real-browser axe in `e2e/accessibility.spec.ts`); manual screen-reader pass: no |
| Visual | Chromatic | UI components | All interactive states | no |

---

## Local verification (passes)

All commands below run from `../SnapFind/`.

| Check | Command | Result |
|-------|---------|--------|
| Rust compile | `cargo check` | pass |
| Rust unit + integration tests | `cargo test --release` | 278 pass, 0 failed, 1 ignored |
| TypeScript types | `npm run typecheck` | 0 errors |
| TypeScript unit tests | `npm run test` | 529 pass, 1 skipped |
| Web build smoke + accessibility + mocked-IPC shell | `npm run test:e2e` | 8/8 pass (Playwright Chromium: 2 smoke + 4 accessibility + 2 mocked-IPC shell) |
| Production bundle | `npm run build` | success; code-split entry chunk ~755 kB (lazy ONNX, QR, Supabase SDK, non-English locales) |

### Still not installed (unchecked)

- Tauri-driver desktop integration — desktop-shell driver e2e not runnable yet
- Appium + WebdriverIO — mobile E2E not set up (`test:mobile` exit-1 stub)
- Chromatic — visual regression not set up
- k6 / criterion — performance benchmarks not runnable yet

## Unit Tests (Rust)

### Database Layer (`../SnapFind/src-tauri/src/db/`)
```rust
// queries_test.rs
#[test]
fn insert_image_dedup_works() {
    let conn = setup_test_db();
    let img = test_image("hash1", "/path/1.jpg");
    insert_image(&conn, &img).unwrap();
    insert_image(&conn, &img).unwrap(); // Same hash
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM images", [], |r| r.get(0)).unwrap();
    assert_eq!(count, 1);
}

#[test]
fn fts5_triggers_fire() {
    let conn = setup_test_db();
    insert_image(&conn, &test_image("h1", "/p/1.jpg")).unwrap();
    upsert_ocr(&conn, "h1", "hello world", "windows_ocr", 0.95).unwrap();
    let results: Vec<String> = conn.prepare("SELECT full_text FROM image_search WHERE full_text MATCH 'hello'")
        .unwrap().query_map([], |r| r.get(0)).unwrap().collect::<Result<_, _>>().unwrap();
    assert_eq!(results.len(), 1);
    assert!(results[0].contains("hello"));
}

#[test]
fn search_ranking_orders_correctly() {
    // Exact phrase > token match > date > folder > confidence
}

proptest! {
    #[test]
    fn sha256_streaming_matches_oneshot(data: Vec<u8>) {
        let stream_hash = hash_streaming(&data);
        let oneshot = hash_oneshot(&data);
        prop_assert_eq!(stream_hash, oneshot);
    }
}
```

### OCR Orchestration (`../SnapFind/src-tauri/src/ocr/`)
```rust
// orchestrator_test.rs
#[tokio::test]
async fn process_image_normalizes_blocks() {
    let result = process_image("test.png", OcrOptions::default()).await.unwrap();
    assert!(!result.blocks.is_empty());
    for block in &result.blocks {
        assert!(block.confidence >= 0.0 && block.confidence <= 1.0);
        assert!(block.bbox.len() == 4);
    }
}

#[tokio::test]
async fn fallback_to_cloud_on_low_confidence() {
    // Mock on-device returning 0.3 confidence, cloud returning 0.95
    // Verify final result uses cloud engine
}

#[tokio::test]
async fn queue_processes_in_priority_order() {
    // Insert 3 items: priority 0, 10, 5
    // Verify processing order: 10, 5, 0
}
```

### Image Utils (`../SnapFind/src-tauri/src/utils/`)
```rust
// image_test.rs
#[test]
fn thumbnail_max_dimension_256() {
    let img = DynamicImage::ImageRgb8(RgbImage::new(2000, 1000));
    let thumb = generate_thumbnail(&img, 256).unwrap();
    assert!(thumb.width() <= 256 && thumb.height() <= 256);
}

#[test]
fn exif_orientation_corrects_rotation() {
    // JPEG with Orientation=6 (rotated 90 CW)
    // After auto-rotate, dimensions swapped
}
```

---

## Unit Tests (TypeScript)

### Hooks (`../SnapFind/src/hooks/`)
```typescript
// useSearch.test.ts
import { renderHook, act } from '@testing-library/react';
import { useSearch } from './useSearch';

test('debounces query at 150ms', async () => {
  const { result } = renderHook(() => useSearch());
  act(() => { result.current.setQuery('test'); });
  expect(result.current.query).toBe('test');
  // Wait for debounce
  await waitFor(() => expect(result.current.debouncedQuery).toBe('test'));
});

test('highlights matched tokens in snippet', () => {
  const { result } = renderHook(() => useSearch());
  const snippet = result.current.highlightSnippet('wifi password guest', 'wifi password');
  expect(snippet).toContain('<mark>wifi</mark>');
  expect(snippet).toContain('<mark>password</mark>');
  expect(snippet).not.toContain('<mark>guest</mark>');
});

// useOcrQueue.test.ts
test('progress updates from Tauri events', () => {
  const { result } = renderHook(() => useOcrQueue());
  act(() => {
    window.__TAURI__.event.emit('ocr-progress', { processed: 5, total: 100 });
  });
  expect(result.current.progress).toEqual({ processed: 5, total: 100 });
});
```

### Components (`../SnapFind/src/components/`)
```typescript
// SearchBar.test.tsx
import { render, screen, fireEvent } from '@testing-library/react';
import { SearchBar } from './SearchBar';

test('Cmd+K focuses search', () => {
  render(<SearchBar />);
  fireEvent.keyDown(document, { key: 'k', metaKey: true });
  expect(screen.getByRole('searchbox')).toHaveFocus();
});

test('recent searches dropdown on focus', () => {
  render(<SearchBar recentSearches={['wifi', 'receipt']} />);
  fireEvent.focus(screen.getByRole('searchbox'));
  expect(screen.getByText('wifi')).toBeInTheDocument();
});

// ResultCard.test.tsx
test('copies highlighted text on button click', async () => {
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  render(<ResultCard text="wifi password" highlights={['wifi']} />);
  fireEvent.click(screen.getByRole('button', { name: /copy/i }));
  await waitFor(() => expect(clipboard).toHaveBeenCalledWith('wifi password'));
});
```

### State (`../SnapFind/src/state/`)
```typescript
// images.test.ts
import { images$ } from './images';

test('optimistic insert updates grid immediately', () => {
  const id = images$.add({ id: '1', file_path: '/test.jpg', ... });
  expect(images$.get(id).file_path).toBe('/test.jpg');
});

test('soft delete hides from grid but keeps in DB', () => {
  images$.delete('1');
  expect(images$.query.visible).not.toContain('1');
  expect(images$.query.all).toContain('1'); // with includeDeleted
});
```

---

## Integration Tests (Playwright + Tauri)

### Setup
```typescript
// playwright.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/integration',
  use: {
    baseURL: 'tauri://localhost', // Tauri custom protocol
    launchOptions: { args: ['--no-sandbox'] },
  },
  webServer: {
    command: 'npm run tauri dev',
    url: 'tauri://localhost',
    timeout: 120000,
  },
});
```

### Critical Flows

```typescript
// tests/integration/import-and-search.spec.ts
test('import folder → index → search → open result', async ({ page }) => {
  // 1. Click "Import Folder"
  await page.click('[data-testid=import-folder-btn]');
  // Native dialog handled via Tauri IPC mock in test setup
  
  // 2. Wait for index complete (mock 10 images)
  await page.waitForSelector('[data-testid=index-complete]', { timeout: 30000 });
  
  // 3. Search
  await page.fill('[data-testid=search-input]', 'wifi password');
  await page.waitForSelector('[data-testid=result-card]', { timeout: 5000 });
  
  // 4. Verify result
  const cards = page.locator('[data-testid=result-card]');
  expect(await cards.count()).toBeGreaterThan(0);
  expect(await cards.first().textContent()).toContain('wifi');
  expect(await cards.first().textContent()).toContain('password');
  
  // 5. Click → detail view
  await cards.first().click();
  await page.waitForSelector('[data-testid=image-detail]');
  expect(await page.locator('[data-testid=ocr-text]').textContent()).toContain('wifi password');
});

test('date filter narrows results', async ({ page }) => {
  // ... setup with known dates
  await page.fill('[data-testid=search-input]', 'receipt');
  await page.click('[data-testid=date-filter]');
  await page.selectOption('[data-testid=date-preset]', 'last-7-days');
  // Verify only recent results
});

test('duplicate detection works', async ({ page }) => {
  // Import same image twice
  // Verify only one appears in grid
  // Verify duplicate badge or count
});

test('pause/resume indexing', async ({ page }) => {
  await page.click('[data-testid=pause-index]');
  // Verify queue stops
  await page.click('[data-testid=resume-index]');
  // Verify continues
});
```

### Mobile (Appium)

```typescript
// ../SnapFind/tests/mobile/android-search.spec.ts
import { remote } from 'webdriverio';

const caps = {
  platformName: 'Android',
  'appium:automationName': 'UiAutomator2',
  'appium:app': './src-tauri/gen/android/app/build/outputs/apk/debug/app-debug.apk',
};

test('search on Android', async () => {
  const driver = await remote({ hostname: 'localhost', port: 4723, capabilities: caps });
  await driver.$('~search-tab').click();
  await driver.$('~search-input').setValue('wifi');
  await driver.waitUntil(async () => (await driver.$$('#result-card')).length > 0);
  const cards = await driver.$$('#result-card');
  expect(cards.length).toBeGreaterThan(0);
  await driver.deleteSession();
});
```

---

## Performance Benchmarks

### Search Latency
```rust
// benches/search_bench.rs
use criterion::{criterion_group, criterion_main, Criterion, BenchmarkId};

fn search_bench(c: &mut Criterion) {
    let mut group = c.benchmark_group("search");
    for size in [1_000, 10_000, 50_000, 100_000] {
        let db = setup_db_with_images(size);
        group.bench_with_input(BenchmarkId::from_parameter(size), &size, |b, &size| {
            b.iter(|| {
                let query = "wifi password receipt";
                search(&db, query, SearchOptions::default()).unwrap();
            });
        });
    }
    group.finish();
}
```

**Targets**:
| Dataset Size | p50 | p95 | p99 |
|-------------|-----|-----|-----|
| 1K | <10ms | <20ms | <30ms |
| 10K | <30ms | <80ms | <120ms |
| 50K | <50ms | <150ms | <250ms |
| 100K | <80ms | <250ms | <400ms |

### Indexing Throughput
```bash
# Run on target hardware
cargo bench --bench index_bench
```

**Targets**:
| Platform | Images/min (screenshots) | Images/min (photos) |
|----------|-------------------------|---------------------|
| M1 Mac | 800 | 400 |
| Ryzen 7 7800X3D | 1000 | 500 |
| iPhone 15 Pro | 300 | 150 |
| Pixel 7 | 250 | 120 |

### Memory Profile
```bash
# Run under heaptrack / Instruments
# Target: <500MB RSS at 50K images
```

---

## Accessibility Testing

### Automated (axe-core)
```typescript
// ../SnapFind/tests/a11y/a11y.spec.ts
import { injectAxe, checkA11y } from 'axe-playwright';

test('image grid has no violations', async ({ page }) => {
  await page.goto('/');
  await injectAxe(page);
  await checkA11y(page, undefined, {
    detailedReport: true,
    rules: { 'color-contrast': { enabled: true } },
  });
});
```

### Manual Checklist (Per Release)

Accessibility tooling is not yet installed, so these manual checks are not yet verified:

- [ ] Search bar focus + announce — NVDA, VoiceOver, TalkBack
- [ ] Results grid navigation — NVDA, VoiceOver, TalkBack
- [ ] Result card: thumbnail alt text — NVDA, VoiceOver, TalkBack
- [ ] Highlighted snippet read correctly — NVDA, VoiceOver, TalkBack
- [ ] Date/folder filters accessible — NVDA, VoiceOver, TalkBack
- [ ] Detail view pan/zoom — NVDA, VoiceOver, TalkBack
- [ ] Settings toggles — NVDA, VoiceOver, TalkBack
- [ ] Error toasts announced — NVDA, VoiceOver, TalkBack

### Color Contrast
- All text: ≥4.5:1 (AA), ≥7:1 (AAA for body)
- Focus indicators: ≥3:1 against adjacent
- Error states: not color-only

---

## Visual Regression (Chromatic)

```typescript
// stories/SearchBar.stories.tsx
export const Default = { args: {} };
export const WithResults = { args: { recentSearches: ['wifi', 'receipt'] } };
export const Loading = { args: { isLoading: true } };
export const Error = { args: { error: 'Index not ready' } };
```

**Components to Cover**:
- SearchBar (4 states)
- ResultCard (3 states: with/without highlights, selected)
- ImageGrid (empty, loading, populated, error)
- ImageDetail (with/without OCR, with/without tags)
- Settings panels (each section)
- Onboarding screens
- Empty states

---

## Test Data Management

### Fixtures
```text
tests/fixtures/
├── images/
│   ├── screenshot-code.png       // High-contrast code
│   ├── receipt-blurry.jpg        // Low quality
│   ├── handwritten-note.jpg      // Hindi + English
│   ├── receipt-structured.jpg    // Table-like
│   └── photo-no-text.jpg         // Negative case
├── ocr-results/
│   ├── screenshot-code.json      // Expected blocks
│   └── ...
└── search-queries/
    ├── exact-match.json
    ├── partial-match.json
    └── no-results.json
```

### Test Database Seeding
```rust
// tests/support/seed.rs
pub fn seed_test_db(conn: &Connection, count: usize) {
    for i in 0..count {
        let hash = format!("{:064x}", i);
        insert_image(conn, &test_image(&hash, &format!("/fake/{}.jpg", i))).unwrap();
        if i % 3 == 0 {
            upsert_ocr(conn, &hash, "wifi password", "windows_ocr", 0.95).unwrap();
        }
    }
}
```

---

## CI/CD Integration

GitHub Actions CI is planned (Week 0); workflows are not yet present in the repo, so these gates are not enforced yet. The example below is the target configuration.

```yaml
# .github/workflows/test.yml
jobs:
  rust-unit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - run: cargo test --workspace --locked

  typescript-unit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
      - run: npm ci && npm run test:unit

  integration:
    runs-on: ubuntu-latest
    needs: [rust-unit, typescript-unit]
    steps:
      - uses: actions/checkout@v4
      - uses: tauri-apps/tauri-action@v0
      - run: npm run test:integration

  mobile-android:
    runs-on: ubuntu-latest
    needs: integration
    steps:
      - uses: actions/checkout@v4
      - uses: tauri-apps/tauri-action@v0
      - run: npm run tauri android build
      - uses: mobile-dev-inc/action-maestro-cloud@v1
        with:
          api-key: ${{ secrets.MAESTRO_API_KEY }}

  performance:
    runs-on: [self-hosted, linux, x64, ryzen]
    if: github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'
    steps:
      - uses: actions/checkout@v4
      - run: cargo bench --bench search_bench -- --save-baseline main
      - uses: benchmark-action/github-action-benchmark@v1
        with:
          tool: 'cargo'
          output-file-path: ./target/criterion/search_bench/estimates.json
          github-token: ${{ secrets.GITHUB_TOKEN }}
```

---

## Release Gates

CI gates are planned, not enforced yet (workflows not yet present). Targets below apply once CI is added.

| Gate | Criteria | Blocker? |
|------|----------|----------|
| PR Merge | All CI green, coverage ≥80% (Rust), ≥75% (TS) | Yes |
| Beta Release | Integration 100% pass, 0 critical Sentry errors in staging | Yes |
| Stable Release | Beta: 7-day retention ≥40%, crash-free >99.5%, NPS ≥40 | Yes |
| Hotfix | Critical bug only, minimal scope, fast-track CI | No |

---

## Bug Triage Labels

| Label | SLA | Example |
|-------|-----|---------|
| `critical` | 4 hours | Data loss, crash on launch, security |
| `high` | 24 hours | Search broken, OCR fails silently, sync loss |
| `medium` | 1 week | UI glitch, slow search, missing feature |
| `low` | Next sprint | Cosmetic, enhancement, docs |
| `wontfix` | - | Out of scope, by design |