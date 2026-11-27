---
title: Onboarding Plan — First Run to First Useful Search
description: Onboarding flow, screen specifications, platform specifics, telemetry, success metrics, and test checklist.
status: planned
last_updated: 2026-11-21
tags: [onboarding, activation, first-run, import]
---

## Table of contents

- [1. Principles](#1-principles)
- [2. Flow](#2-flow)
- [3. Screen specification](#3-screen-specification)
- [4. Platform specifics](#4-platform-specifics)
- [5. Telemetry (opt-in only)](#5-telemetry-opt-in-only)
- [6. Success metrics & validation gates](#6-success-metrics--validation-gates)
- [7. Test checklist](#7-test-checklist)
- [8. Implementation status (snapshot)](#8-implementation-status-snapshot)
- [9. Related documents](#9-related-documents)

---

# Onboarding Plan — First Run to First Useful Search

> **Purpose**: turn a fresh install into a user who has imported images and
> completed one useful search. Activation target: **40% of signups import ≥5
> images** (`design-plan.md` §Success Metrics). Delivery: Week 4 in
> `implementation-plan.md`.

---

## 1. Principles

1. **Privacy first**: explain local-first before requesting any permission.
2. **One decision per screen**: no multi-column forms, no jargon.
3. **Skippable but resumable**: users can skip; the flow can be restarted from
   Settings.
4. **Value before configuration**: reach a first search in under 2 minutes.
5. **No forced account**: sync/sign-in is optional and comes last.

---

## 2. Flow

```mermaid
flowchart TD
  A[1. Welcome] --> B[2. Privacy promise]
  B --> C{Platform}
  C -->|Desktop| D[3a. Choose folders]
  C -->|Mobile| E[3b. Photo permission]
  D --> F[4. Import + OCR progress]
  E --> F
  F --> G[5. Try a search]
  G --> H[6. Done / optional sign-in]
  H --> I[App shell]
  G -->|skip| I
  A -->|skip| I
```

State is persisted in the `settings` table:
`onboarding_completed = 'true'|'false'`, `onboarding_step = '1'..'6'`.
Changing either from Settings → General → "Replay setup" restarts the flow.

> **Status:** `onboarding_completed` / `onboarding_step` settings keys exist in
> the `settings` table but are **not seeded**; the onboarding UI directory is
> planned but not created.

---

## 3. Screen specification

| #   | Screen            | Primary copy                                                                                                                                                       | Action                       | Secondary                       |
| --- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | ------------------------------- |
| 1   | Welcome           | "Find any screenshot by the words inside it."                                                                                                                      | Get started                  | Skip setup                      |
| 2   | Privacy           | "Your library is indexed on this device. Optional AI search or gallery sharing sends only the data you choose; device sync and Azure cloud OCR are not available." | Sounds good                  | Learn more → `security-plan.md` |
| 3a  | Folders (desktop) | "Which folders should we index? Screenshots and Downloads are good starting points."                                                                               | Add folder / Use suggestions | Choose later                    |
| 3b  | Photos (mobile)   | "Allow access to photos so we can read the text inside them. Nothing is uploaded."                                                                                 | Allow photos                 | Limited access / Not now        |
| 4   | Import progress   | "Reading text in {n} images…" with OCR progress bar and cancel                                                                                                     | Wait / Pause                 | Index in background             |
| 5   | First search      | "Try a word you remember — like a password, receipt total, or booking ID." Prefilled example chip                                                                  | Search                       | Skip                            |
| 6   | Done              | "You're ready. Search works offline, even with no network."                                                                                                        | Open library                 | Optional: pair a device         |

Visual language should follow the shipped Tauri app primitives in `SnapFind/src/components/ui/` and its Tailwind styles, with generous spacing, one primary action and visible keyboard focus. The old `web-ui/` prototype is not part of the current checkout.

> **Status:** Onboarding flow not implemented; desktop folder suggestion logic in progress.

---

## 4. Platform specifics

### Desktop (Windows/macOS/Linux)

- Folder picker via Tauri dialog (`@tauri-apps/plugin-dialog`) — never ask for
  broad filesystem capability in the webview.
- Suggested folders: `~/Pictures/Screenshots`, `~/Downloads`,
  `%USERPROFILE%\Pictures\Screenshots`, `~/Pictures`.
- Show incremental `ImportReport`: found / added / duplicates / failed.

### Android

- `READ_MEDIA_IMAGES` (API 33+), `READ_EXTERNAL_STORAGE` (legacy).
- Explain why before the system prompt; handle "Don't allow" with a
  limited-access path and a Settings deep link.
- Prioritize the Screenshots album.

> **Status:** Android/iOS not implemented (mobile deferred); platform config not generated.

### iOS

- `NSPhotoLibraryUsageDescription` with the exact local-first wording from
  screen 3b.
- Use `PHPickerViewController` for one-time selection if full library access
  is denied.
- Handle restricted/photos-not-ready states without crashing.

> **Status:** iOS not implemented (mobile deferred).

---

## 5. Telemetry (opt-in only)

| Event                       | Properties                 | PII rule          |
| --------------------------- | -------------------------- | ----------------- |
| `onboarding_started`        | platform, version          | no paths          |
| `onboarding_step_completed` | step, duration_ms          | no query text     |
| `folders_added`             | count only                 | no folder names   |
| `first_search_success`      | ms_to_result, result_count | **no query text** |
| `onboarding_skipped`        | step                       | no PII            |

Telemetry is disabled unless the user opts in (Privacy settings). See
`security-plan.md` §Data Minimization.

> **Status:** Telemetry SDK not wired; events not emitted yet.

---

## 6. Success metrics & validation gates

| Metric                                | Target                            |
| ------------------------------------- | --------------------------------- |
| Activation (import ≥5 images)         | 40% of signups                    |
| Median time to first search           | <120 s                            |
| Completion rate (screen 6 reached)    | ≥60%                              |
| Skip rate at privacy screen           | <15% (privacy message is trusted) |
| First-search success (click a result) | ≥80%                              |

These feed the Week 2 / Week 4 validation gates in `design-plan.md`.

---

## 7. Test checklist

- [ ] Fresh install shows screen 1; skip goes directly to the app shell
- [ ] `onboarding_completed` persists across restart
- [ ] Replay setup from Settings restarts at screen 1
- [ ] Folder picker returns recursive image list; duplicates are skipped
- [ ] Permission denied paths on Android/iOS degrade gracefully
- [ ] OCR progress events update the UI without blocking navigation
- [ ] First-search example returns at least one result from seeded fixtures
- [ ] Keyboard-only completion (Tab/Enter/Escape) works on every screen
- [ ] No network requests during onboarding unless user opts into sync

---

## 8. Implementation status (snapshot)

| Item                                                | State           | Notes                                       |
| --------------------------------------------------- | --------------- | ------------------------------------------- |
| `src/components/onboarding/`                        | ⬜              | directory planned in `design-plan.md`       |
| `onboarding_completed` / `onboarding_step` settings | ⬜              | settings table exists; keys not yet written |
| Desktop folder suggestion logic                     | ⬜              | import command in progress                  |
| Android/iOS permission copy                         | 📐 defined here | platform config not generated               |
| Telemetry events                                    | ⬜              | opt-in gate exists by design                |

Legend: ✅ implemented · 🟡 partial · 📐 designed only · ⬜ not started.

---

## 9. Related documents

| Topic                              | File                                                  |
| ---------------------------------- | ----------------------------------------------------- |
| Product scope & activation targets | `docs/design-plan.md`                                 |
| Week 4 delivery                    | `docs/implementation-plan.md`                         |
| Privacy wording & data limits      | `docs/security-plan.md`                               |
| Accessibility of the flow          | `docs/accessibility-plan.md`                          |
| Localization of copy               | `docs/i18n-plan.md`                                   |
| Current app UI patterns            | `SnapFind/src/components/ui/`, `SnapFind/src/styles/` |
