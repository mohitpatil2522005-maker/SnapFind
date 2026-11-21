# Inspector feedback — iteration 1

## Verdict: FAIL

The implementation compiles and the automated Rust/TypeScript gates are mostly
green, but the desktop tray and shortcut behavior is not wired through to the
React app, so several acceptance-criteria actions are no-ops.

## Verification

- Reviewed worktree and commit `3234b20`. The worktree also contains unrelated
  pre-existing `AGENTS.md` changes; those were not touched. The implementation
  commit is limited to the expected desktop files.
- `npm run typecheck` — PASS.
- `npm run test -- --run` — PASS, 56 tests in 10 files.
- `npm run lint` — PASS.
- `npm run format:check` — FAIL: `src/App.tsx` and pre-existing `README.md`
  are not formatted.
- `npm run build` — PASS.
- `npm run tauri build` — PASS; MSI and NSIS bundles produced.
- `cargo check` — PASS, with existing dead-code warnings.
- `cargo test` — PASS, 51 tests.
- `cargo fmt --check` — BLOCKED because the installed Rust toolchain lacks the
  `rustfmt` component.

## Findings

### Blocking

1. **Tray actions are emitted but never consumed.** `src-tauri/src/lib.rs`
   emits `tray-capture` and `tray-reindex` and only shows/focuses the window for
   the search/settings entries. `src/App.tsx` has no listeners for
   `tray-capture`, `tray-reindex`, or `search-summoned`. Consequently tray
   Smart capture and Re-index do nothing, and the search global shortcut does
   not focus or select the search field.

2. **The global search shortcut is only half implemented.** The Rust callback
   emits `search-summoned`, but there is no typed event wrapper or React
   subscription that focuses the search input. This fails the “global shortcut
   summons SnapFind” behavior beyond merely showing the window.

### Significant gaps

3. **Worker and model settings are persisted but not functional.** The UI
   writes `ocr_workers`, `visual_search_enabled`, and
   `meaning_search_enabled`, but no backend reads these keys. OCR still runs a
   single worker and visual/meaning channels are not implemented or gated by
   these settings. This does not satisfy the requested settings behavior.

4. **Cache behavior is incomplete and untested.** Clearing removes files and
   nulls database paths, but `get_thumbnail` regenerates a thumbnail in memory
   without writing it back to the cache. Thus cache metrics remain empty after
   normal reads and invalidation is not exercised. There are no focused tests
   for cache metrics, clear, or invalidation.

5. **Coverage is incomplete for the requested acceptance criteria.** There are
   no focused tests for tray/shortcut behavior, settings persistence, cache
   behavior, or processing-row recovery. Search has only one parser test and
   does not verify malformed dates, quoted filter values, or all requested
   syntax combinations.

## Positive checks

- Settings and watched-folder persistence paths exist and are loaded at startup.
- OCR stale `processing` rows are reclaimed after 15 minutes; pause/resume and
  retry commands remain present.
- The typed lexical parser supports the basic `~`, `like:`, `in:`, `after:`,
  and `before:` cases, and the existing search tests pass.
- No credentials, OCR text, or user images were added by commit `3234b20`.

## Required follow-up

Wire all tray/global-shortcut events into typed frontend listeners and actual
actions, make persisted worker/model settings affect runtime behavior (or
explicitly constrain the UI), implement cache write-back/invalidation tests,
and add focused tests for settings, recovery, syntax, and tray/shortcut
integration. Re-run formatting after these fixes.
