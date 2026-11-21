---
title: Accessibility Plan — WCAG 2.2 AA
description: Keyboard contract, component requirements, contrast/motion, screen reader matrix, automated testing, and release checklist.
status: planned
last_updated: 2026-11-21
tags: [accessibility, a11y, wcag, keyboard, screen-reader]
---

## Table of contents

- [1. Standard & scope](#1-standard--scope)
- [2. Keyboard contract](#2-keyboard-contract)
- [3. Component requirements](#3-component-requirements)
- [4. Contrast & motion](#4-contrast--motion)
- [5. Screen reader matrix](#5-screen-reader-matrix)
- [6. Automated testing](#6-automated-testing)
- [7. Release checklist](#7-release-checklist)
- [8. Implementation status (snapshot)](#8-implementation-status-snapshot)
- [9. Related documents](#9-related-documents)

---

# Accessibility Plan — WCAG 2.2 AA

> **Purpose**: make every core flow usable with keyboard, screen reader, and
> low-vision settings on desktop and mobile. Work is tracked as an ongoing
> track from Week 4 in `implementation-plan.md`.

---

## 1. Standard & scope

**Target**: WCAG 2.2 Level AA for all user-facing surfaces (onboarding, library,
search, detail view, settings, dialogs).

| Surface | Key risks |
|---------|-----------|
| Image grid | Keyboard navigation, focus visibility, meaningful card labels |
| Search bar | Debounced results announced without stealing focus |
| Detail dialog | Focus trap/restore, image alternatives |
| Filters | Slider/Select accessible names and value announcements |
| OCR queue progress | Live-region updates without spam |
| Mobile photo grid | Touch target size, TalkBack/VoiceOver labels |

> **Status:** Accessibility tooling (jest-axe/axe-core) is not implemented; screen-reader passes not run.

---

## 2. Keyboard contract

| Shortcut | Action | Scope |
|----------|--------|-------|
| `Cmd/Ctrl + K` | Focus search / open command palette | Global |
| `Enter` | Open focused result | Results grid |
| `Escape` | Clear search, or close topmost dialog | Global |
| `← / →` | Move between results | Results grid |
| `Cmd/Ctrl + C` | Copy highlighted text | Detail view |
| `Tab` / `Shift+Tab` | Natural order; visible focus ring | Everywhere |
| `Space` | Toggle switch / checkbox | Controls |

Implementation notes:

- Never remove focus outlines; use `focus-visible` styles from shadcn primitives.
- Dialogs must trap focus and restore it to the trigger on close (Radix default).
- Debounced search results are announced via a polite `aria-live="polite"`
  region containing only the result count — not the entire result list.

> **Status:** Global `Cmd/Ctrl+K` is a prototype in `web-ui` app shell; Tauri app pending.

---

## 3. Component requirements

| Component | Requirement |
|-----------|-------------|
| Search input | `<label>` (visually hidden), `aria-describedby` hint, `role="searchbox"` |
| Result card | `role="button"`/`tabIndex=0`, accessible name = filename + folder + date |
| Highlight `<mark>` | `aria-label` on snippet wrapper reads plain text; visual mark is decorative |
| Thumbnail | `alt` = "Thumbnail of {filename}" or `role="img"` with label |
| Badge | Text is real text, not color-only (confidence shown as "98% OCR") |
| Slider | `aria-label`, `aria-valuetext` ("70 percent minimum confidence") |
| Switch | `role="switch"`, `aria-checked`, label associated via `htmlFor` |
| Progress | `role="progressbar"` with `aria-valuenow/min/max` |
| Toasts | `aria-live="polite"`, auto-dismiss ≥5 s |

Color is never the sole carrier of meaning: confidence, source, and error
states always include text or icons.

---

## 4. Contrast & motion

- Text contrast ≥4.5:1; large text and UI boundaries ≥3:1 in both themes.
- Focus indicator ≥3:1 against adjacent colors; never rely on glow alone.
- Respect `prefers-reduced-motion`: disable card hover lifts, shimmer, and
  progress animations; keep state changes instant.
- Support 200% zoom and 320 CSS-pixel width without horizontal scrolling.
- Minimum touch target 44×44 CSS px on mobile.

---

## 5. Screen reader matrix

| Platform | Reader | Flows to verify |
|----------|--------|-----------------|
| Windows | NVDA + Chrome | onboarding, search, detail dialog, settings |
| macOS | VoiceOver + Safari | same; command palette |
| iOS | VoiceOver | photo permission, grid, share action |
| Android | TalkBack | permission, grid, filters |

Manual script (per release): navigate entirely with keyboard/reader; confirm
every control has a meaningful name, current state, and predictable order;
confirm no focus is lost after dialog close or result navigation.

> **Status:** Platform screen-reader passes not run.

---

## 6. Automated testing

```ts
// tests with axe-core via Vitest + jsdom (see testing-plan.md)
import { axe, toHaveNoViolations } from 'jest-axe'
expect.extend(toHaveNoViolations)
expect(await axe(render(<SearchBar />).container)).toHaveNoViolations()
```

- `web-ui/`: run Lighthouse accessibility audit on the running dev server.
- CI gate: no new axe violations on the component test suite.
- Visual regression (Chromatic) includes focus states and dark theme.

> **Status:** axe-core CI gate not configured; `jest-axe`/`axe-core` not added.

---

## 7. Release checklist

- [ ] Automated axe check passes
- [ ] Keyboard-only pass on all 6 onboarding screens
- [ ] Screen reader pass on each platform in the matrix
- [ ] 200% zoom / 320px layout check
- [ ] Reduced-motion check
- [ ] Contrast audit of both themes (OKLCH tokens in `globals.css`)
- [ ] No color-only status indicators
- [ ] Focus restored after every dialog

---

## 8. Implementation status (snapshot)

| Item | State | Notes |
|------|-------|-------|
| shadcn/Radix primitives (focus trap, labels) | 🟡 | `web-ui/src/components/ui/` and Tauri frontend |
| Global `Cmd/Ctrl+K` | ✅ (prototype) | `web-ui` app shell; Tauri app pending |
| `aria-live` result count | ⬜ | not implemented |
| axe-core CI gate | ⬜ | not configured |
| Platform screen-reader passes | ⬜ | not run |
| Reduced-motion handling | ⬜ | not implemented |

Legend: ✅ implemented · 🟡 partial · ⬜ not started.

---

## 9. Related documents

| Topic | File |
|-------|------|
| Ongoing track (Week 4+) | `docs/implementation-plan.md` |
| Keyboard shortcuts | `docs/search-subsystem.md`, `docs/architecture.md` |
| UI patterns | `web-ui/README.md` |
| Test strategy | `docs/testing-plan.md` |
| Localized labels | `docs/i18n-plan.md` |
