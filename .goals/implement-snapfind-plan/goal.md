# Goal: Implement SnapFind desktop plan

## User Request

"now implement this plan now"

## Refined Goal

Implement the desktop-first SnapFind plan from `plan.md` as a cohesive,
working application. Prioritize features that are already specified and can
be verified in the current Windows desktop build: reliable indexing, OCR
queue operations, desktop settings and tray behavior, advanced lexical search,
search syntax, cache and worker controls, and UI integration. The goal must
preserve deferred boundaries for sync, billing, mobile clients, cloud OCR,
and public Tauri command compatibility.

## Acceptance Criteria

- [ ] The desktop app builds with `npm run build`, `npm run tauri build`
  where the environment supports it, Rust check/tests pass, and no new
  TypeScript or Rust errors remain.
- [ ] Settings expose and persist watched folders, parallel workers,
  visual-search preference, meaning-search preference, re-index, rebuild,
  and thumbnail cache operations where supported by the current platform.
- [ ] A global shortcut summons SnapFind and a system tray provides
  search/smart-capture/settings/re-index/quit actions.
- [ ] OCR queue supports reliable paused state, processing-row recovery,
  pause, resume, and retry behavior.
- [ ] Search supports exact phrases, prefix matches, near-matches, and
  `~`, `like:`, `in:`, `after:`, `before:` syntax through one typed parser.
- [ ] Advanced visual/semantic result channels are implemented behind
  optional, local model runtimes when dependencies are available and do not
  reduce existing lexical search when models are absent.
- [ ] Thumbnail cache has metrics, clearing, invalidation, and a usable
  settings control.
- [ ] Focused Rust and Vitest tests cover filename suggestions, search parser,
  queue recovery, cache behavior, and settings persistence.
- [ ] No credentials, user images, OCR text, or secrets are added to git.

## Scope Boundaries

**In scope:**
- Desktop Windows implementation and cross-platform-safe Rust changes.
- Existing Tauri commands and files; new commands only when backward-compatible.
- Local SQLite, FTS5, OCR, watcher, capture, settings, search, cache,
  system tray, and optional local model integration.
- New dependencies only when directly needed and compatible with repository
  conventions; model downloads remain explicit and no cloud upload.

**Out of scope:**
- iOS/Android projects and platform entitlements.
- Supabase, PowerSync, device sync, authentication and pairing.
- Stripe, tiers, credits, checkout and webhooks.
- Azure cloud OCR.
- SQLCipher enablement unless a complete migration/keychain design is
  approved and implementable within this goal.
- Pushing to GitHub or publishing a release.

## Applicable Project Conventions

**Quality gate commands:**
- `cd SnapFind && npm run typecheck`
- `cd SnapFind && npm run test`
- `cd SnapFind && npm run lint`
- `cd SnapFind && npm run format:check`
- `cd SnapFind && npm run build`
- `cd SnapFind/src-tauri && cargo check`
- `cd SnapFind/src-tauri && cargo fmt --check`
- `cd SnapFind/src-tauri && cargo test`

**Commit convention:**
- Conventional commits from repository guidance.
- Builder/Inspector commits use `[B]` and `[I]` markers and Assisted-by trailers.

**Guidelines:**
- `AGENTS.md`
- `docs/architecture.md`
- `docs/search-subsystem.md`
- `docs/feature-screenshot-suggestions.md`
- `plan.md`

**Rules:**
- No database schema migration or public Tauri command signature changes
  unless the implementation requires an additive migration and compatibility
  wrapper.
- Preserve the worktree's unrelated changes.
- Do not push, publish, sign or notarize.
