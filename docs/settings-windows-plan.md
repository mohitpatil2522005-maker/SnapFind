---
title: "Settings Page & Settings Windows — Analysis, Plan and i18n Spec"
description: "Element-by-element analysis of the reference settings screenshots, the multi-window settings architecture (hub window + one configuration window per option), behavior spec, and the internationalization contract (locales, catalogs, ICU plurals, Intl formatting, RTL)."
status: reference
last_updated: 2026-11-27
tags: [settings, windows, tauri, i18n, localization, rtl, ui]
---

# Settings Page & Settings Windows — Analysis, Plan and i18n Spec

> **Scope**: the settings _interface_ of SnapFind (desktop, Tauri 2 + React 19 + TypeScript).
> The reference screenshots are of **Glimpse, an external product mentioned as
> inspiration/reference**. SnapFind's settings UX follows this repository's own modules; it is
> not derived from Glimpse source. Backend behaviours that do not exist yet (visual/semantic
> model downloads) are marked **Missing** per `AGENTS.md` — see
> [§7 Known gaps](#7-known-gaps--what-the-ui-assumes).

## Table of contents

- [1. What the screenshots show](#1-what-the-screenshots-show)
- [2. Element-by-element analysis](#2-element-by-element-analysis)
- [3. Architecture](#3-architecture)
- [4. Layout & visual system](#4-layout--visual-system)
- [5. Behavior specification](#5-behavior-specification)
- [6. Internationalization contract](#6-internationalization-contract)
- [7. Known gaps / what the UI assumes](#7-known-gaps--what-the-ui-assumes)
- [8. Implementation map](#8-implementation-map)
- [9. Verification](#9-verification)

---

## 1. What the screenshots show

| #   | Surface                   | Content                                                                                                                                                                                                |
| --- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Settings window, top      | Title bar (`Glimpse Settings`), page title `Settings`, **General** (keyboard shortcut, start with Windows), **Folders** (3 folder rows + summary bar + `Add folder`), **Visual search** (first toggle) |
| 2   | Settings window, scroll 2 | **Visual search** (model download row with progress), **Search by meaning** (toggle + model download row), **Indexing** (first row)                                                                    |
| 3   | Settings window, scroll 3 | **Visual search** complete (toggle + model + GPU row), **Search by meaning** complete, **Indexing** (OneDrive, parallel workers, index status + actions)                                               |
| 4   | Settings window, bottom   | **Indexing** tail (index actions, thumbnail cache + `Clear`), **About** (version, description, `Open data folder`, `Open log`)                                                                         |
| 5   | Main search window        | Search field, result grid with highlighted matches, preview pane with `1250×1770 · Saturday, October 3, 2026, 18:06 · screenshots`, status bar, and the **gear icon** that opens the settings surface  |

The required interaction change over the reference: the settings **page** is an index of options,
and **clicking any option shows that option's configuration controls**. The reference opened a new
OS window per option; SnapFind keeps **one** settings window and routes between sections inside it,
so browsing every option cannot litter the taskbar with a window per click.

---

## 2. Element-by-element analysis

### 2.1 Window chrome (all windows)

| Element                 | Visual cue                                                                                 | Purpose                                                            | Typical use case                                  |
| ----------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------- |
| App icon + window title | Rounded-square indigo icon with white magnifier, `SnapFind Settings` (plus ` - <section>`) | Identifies the window in the taskbar/Alt-Tab and to screen readers | Finding the one settings window again via Alt-Tab |
| Window controls         | `— □ ✕` at the trailing edge of the title bar                                              | Native minimize / maximize / close                                 | Closing settings after changing a shortcut        |
| Page title `Settings`   | 30–34 px bold, top of content                                                              | Confirms surface; anchor for `document.title`                      | First glance after opening from the gear icon     |

### 2.2 General section

| Element                                   | Visual cue                                                                                                | Purpose                                                                                                                                                            | Typical use case                                                                   |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Section heading `General`                 | Small bold label above card group                                                                         | Groups global app behaviour                                                                                                                                        | Scanning the page for the right group                                              |
| Keyboard shortcut card                    | Keyboard glyph icon, title, description, status line, modifier chips + key menu                           | Registers the global hotkey that summons the app from anywhere; description states it is **checked against shortcuts other apps already use** (conflict detection) | User changes `Ctrl+Shift+S` to `Win+Alt+S` because another tool owns the old chord |
| Modifier chips `Win` `Ctrl` `Alt` `Shift` | Pill buttons; **active = filled accent**, inactive = dark surface                                         | Compose the chord; mixed active set is shown at a glance                                                                                                           | Activating `Win` + `Alt` only                                                      |
| `+` separator                             | Literal plus between modifiers and key                                                                    | Visual grouping of chord parts                                                                                                                                     | —                                                                                  |
| Key dropdown `S ▾`                        | Single-select menu with chevron                                                                           | Chooses the non-modifier key (`A`–`Z`, `0`–`9`, `F1`–`F12`)                                                                                                        | Picking `S` for "search"                                                           |
| `Current shortcut` status                 | **Green** text line under the description                                                                 | Confirms the chord is registered/valid; green = healthy                                                                                                            | Verifying the change took effect                                                   |
| Start with Windows card                   | Power glyph, title, description                                                                           | Launches silently in the tray at sign-in so the hotkey is live immediately                                                                                         | User wants screenshots searchable without手动 launching                            |
| Toggle + `On`/`Off` text                  | Accent pill with dark knob at inline-end (on) / grey pill, knob at inline-start (off), plus explicit word | State must be readable without colour perception                                                                                                                   | Quick scan of what is enabled                                                      |

### 2.3 Folders section

| Element                     | Visual cue                                                                                     | Purpose                                                        | Typical use case                                         |
| --------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------- |
| Section description         | Muted paragraph: indexed + watched, `in:name` semantics, removal takes images out of the index | Sets expectations before a destructive action                  | Understanding why a renamed folder "disappeared"         |
| Folder row                  | Folder icon · absolute path · `178 images`                                                     | One watched root with its current index size                   | Checking which root holds most screenshots               |
| Name field (`screenshots`)  | Bordered text input under the row                                                              | The name used by `in:name` search filters                      | Naming the OneDrive root `screenshots-1` to disambiguate |
| `Subfolders` checkbox       | Accent square + check glyph + label                                                            | Include nested folders in indexing/watch                       | Turning off for a Downloads root with huge trees         |
| Open-in-file-manager button | Folder-open glyph icon button                                                                  | Reveals the folder in the OS file manager                      | Verifying which folder is meant                          |
| Remove button               | Trash glyph icon button (destructive)                                                          | Detaches the root; its images leave the index                  | Removing a stale OneDrive path                           |
| Summary bar                 | `3 folders · 250 images indexed` on the inline-start side                                      | Totals at a glance, reconciles with the main window status bar | Sanity check after adding a folder                       |
| `+ Add folder` button       | Accent filled button, leading `+`                                                              | Opens the native folder picker (`dialog:default`)              | Adding `D:\Scans`                                        |

### 2.4 Visual search section

| Element                                | Visual cue                                                                                                                | Purpose                                                                                        | Typical use case                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `Search by what images look like` card | Eye/target glyph, title, description, toggle + `On`                                                                       | Enables semantic image search ("network diagram", "bar chart") **runs entirely on this PC**    | Finding a diagram whose OCR text does not contain "diagram" |
| Model download row                     | Download glyph, `Model: CLIP ViT-B/16`, status line, licence/source link line, progress bar, `133 MB of 391 MB`, `Cancel` | One-time model fetch from Hugging Face with live progress; copy states **nothing is uploaded** | First-run setup; user cancels to save bandwidth             |
| Licence/source line                    | Accent hyperlink `CLIP ViT-B/16 · MIT (OpenAI CLIP) · huggingface.co/Xenova/clip-vit-base-patch16`                        | Provenance + licence transparency (compliance)                                                 | Checking licence before use at work                         |
| Progress bar                           | Thin accent fill on grey track, width ∝ bytes                                                                             | Determinate progress for a large download                                                      | Watching 137/391 MB                                         |
| `Cancel` button                        | Secondary surface button                                                                                                  | Aborts the download, deletes partial file                                                      | Metered connection                                          |
| `Use the graphics card` card           | Chip/glyph icon, description names **DirectX 12** with CPU fallback                                                       | GPU acceleration for visual indexing, honest fallback note                                     | Speeding up first index on a gaming PC                      |

### 2.5 Search by meaning section

| Element                                      | Visual cue                                                                                                        | Purpose                                | Typical use case                        |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------- |
| `Search the text in images by what it means` | `AA` type glyph, examples in quotes ("invoice"→"receipt"/"factura"), `100+ languages`, `Runs entirely on this PC` | Semantic _text_ search over OCR output | Finding a "factura" by typing "invoice" |
| `Model: EmbeddingGemma 2 (text)` row         | Same anatomy as CLIP row; `330 MB`, `Apache 2.0 (Google)`                                                         | Text embedding model download          | Second one-time download at setup       |

### 2.6 Indexing section

| Element                              | Visual cue                                                                                                                                         | Purpose                                               | Typical use case                           |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------ |
| `Include OneDrive online-only files` | Cloud glyph, toggle **Off**, trade-off description (takes disk space until OneDrive frees it)                                                      | Hydrate cloud placeholders so they can be OCR'd       | Enabling only on a desktop with spare disk |
| `Parallel workers`                   | Activity glyph, spin input `6` with stacked chevrons, description cites `12 logical processors`                                                    | OCR/decode parallelism; throughput vs. responsiveness | Lowering to 2 while gaming                 |
| `Index` row                          | Layers glyph, dense stats `253 images · 214 with text · 0 visual · 0 by meaning · 0 unreadable · 8 MB on disk`, buttons `Re-index now`, `Rebuild…` | Index health + maintenance actions                    | Rebuilding after restoring from backup     |
| `Thumbnail cache` row                | Image glyph, `Empty. Small previews are made as Command Palette searches need them.`, `Clear` (disabled when empty)                                | Cache size + reclaim                                  | Clearing 2 GB of previews                  |

### 2.7 About section

| Element                         | Visual cue                                                                                              | Purpose                                              | Typical use case                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------- |
| App icon + `SnapFind <version>` | Product glyph, version line                                                                             | Version identity for bug reports                     | Copying the version into a support mail |
| Description                     | `Find any screenshot or image by the text in it or by what it looks like. Everything stays on this PC.` | Privacy statement on the surface that gets inspected | Confirming local-first behaviour        |
| `Open data folder` / `Open log` | Two secondary buttons                                                                                   | Jump to the app data dir / log file                  | Attaching a log to a bug report         |

### 2.8 Main window (entry point)

| Element                     | Visual cue                                                                                         | Purpose                                      | Typical use case                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------- |
| Gear (cog) icon             | Trailing edge of the search row; a toothed cog, deliberately not the sun glyph of the theme toggle | **Opens — or focuses — the settings window** | Reaching settings without leaving search             |
| Result tiles / preview meta | `1250×1770 · Saturday, October 3, 2026, 18:06 · screenshots`                                       | Regional date/time formatting lives here too | Confirming the settings' locale choice took effect   |
| Status bar                  | `254 images · 215 with text · visual off · indexed 1 new image · Ctrl+Shift+S to summon`           | Live index summary + the current shortcut    | Discovering the hotkey the shortcut setting controls |

---

## 3. Architecture

```
main window (label "main")
   └─ gear button ─────────────► settings window (label "settings")
                                    hash #/settings/hub            ← hub, the index of options
                                    hash #/settings/<section>[/<focusId>]
                                      sections: general | folders | visual | meaning
                                                | faces | advanced | account | indexing
                                                | about | language
```

- **One SPA, one settings window.** `index.html` boots the same bundle in every window;
  `SettingsWindowHost` routes on `location.hash` (`#/settings/<section>`) and falls back to the
  webview label (`getCurrentWindow().label`, legacy `settings-<section>` labels included). Hash
  routing (not query strings) so the production asset resolver never sees a query.
- **One window, many routes.** Clicking an option inside the settings window changes the hash in
  place (plus the OS title, `setCurrentSettingsTitle`), so the hub, every section and
  "All settings" share the window labelled `settings`. A window per option was the original
  design and left a taskbar full of `SnapFind Settings` entries for one visit.
- **Window lifecycle** (`src/tauri/settings-windows.ts`): `openSettingsWindow(kind, { focusId })`
  from the library window focuses the existing settings window (unminimize + show + focus),
  retitles it and asks it to navigate via the `settings://navigate` event; when none is open it
  creates one centred `WebviewWindow` labelled `settings` — 1000×860 (hub) / 920×760 (sections),
  min 680×520. Inside the settings window it only navigates. The library window never takes a
  settings hash (a reload would boot it into the settings SPA). Outside Tauri (browser/tests) it
  degrades to hash routing in-page.
- **Single process.** `tauri-plugin-single-instance` (registered first in `lib.rs`) focuses the
  running window instead of starting a second app, watcher, OCR queue and tray icon.
- **`focusId`** lets the hub deep-link to one control inside a section: the section scrolls to
  `[data-focus-id="…"]` and flashes it.
- **Permissions** (`src-tauri/capabilities/default.json`, minimal edit):
  `windows: ["main", "settings*"]` + `core:webview:allow-create-webview-window`,
  `core:webview:allow-get-all-webviews`, `core:window:allow-show`,
  `core:window:allow-set-focus`, `core:window:allow-set-title`, `core:window:allow-unminimize`.
  Verified against `tauri-2.12.7` sources: `core:webview:default` is only
  `allow-get-all-webviews`, `allow-webview-position`, `allow-webview-size`,
  `allow-internal-toggle-devtools` — it does **not** include window creation, and a capability
  scoped to `["main"]` leaves new windows without `dialog`/`opener`/`global-shortcut`.
- **State**: `src/state/settings.ts` (Legend-State, persisted through `get_settings`/`set_setting`)
  holds scalar settings; `src/state/model-downloads.ts` holds model download progress fed by the
  backend contract in `docs/settings-contract.md` (sibling work) and degrades to
  `not-installed` when those commands are absent.
- **IPC**: all calls go through `src/tauri/commands.ts`-style typed wrappers; every optional
  backend command is `try/catch`-guarded so the UI is honest ("Not available in this build")
  rather than broken.

## 4. Layout & visual system

Design tokens are Tailwind v4 theme colors (`src/styles/global.css`, `@theme`), matching the
screenshots: near-black canvas `#1b1b1d`, card `#2a2a2c` at 14 px radius, text `#f2f2f5`,
muted `#a5a5ab`, accent cyan `#4db8ff` (toggles on, primary buttons, links, progress fill),
positive green `#7ad97a` (`Current shortcut`), secondary button `#3a3a3c`, field `#1f1f21` with
`#48484a` border, disabled `#2e2e30`/`#6a6a6e`.

**Every spatial utility is logical** so RTL mirrors for free: `ps-`/`pe-`/`ms-`/`me-`,
`start-`/`end-`, `text-start`/`text-end`, `border-s`, `rounded-s-*`, `space-x-*` → `flex` + `gap`.
Chevrons and similar directional glyphs get `rtl:-scale-x-100`. Progress fill is anchored with
`start-0`, so it grows from the inline-start edge in both directions.

Row anatomy (identical in hub and section windows):

```
┌──────────────────────────────────────────────────────────────┐
│ [icon]  Title                                     [control] › │
│         description text (wraps, muted)                       │
│         status / links / progress (optional)                  │
└──────────────────────────────────────────────────────────────┘
```

## 5. Behavior specification

| Surface           | Behavior                                                                                                                                                                                                                                                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hub               | Every row is a `<button>` (keyboard reachable, visible focus ring). Click → `openSettingsWindow(row.section, { focusId: row.focusId })`. Rows show **live current values** (shortcut chord, On/Off, folder totals, model status, worker count, cache size, version, language).                                                                            |
| General           | Modifier chips toggle independently; key menu lists `A`–`Z`, `0`–`9`, `F1`–`F12`. On change → `set_search_hotkey("Ctrl+Alt+S")`-style chord; success shows green `Current shortcut`, conflict shows a red line (backend conflict detection). `Start with Windows` toggle persists immediately.                                                            |
| Folders           | Rows stream from `list_search_folders` (`folder`, `count`). Name edits debounce and persist; `Subfolders` toggles immediately; open uses the OS file manager; remove is **two-step** (trash arms the row → `Remove?` + confirm) because it takes images out of the index. `Add folder` opens the native picker then imports. Summary bar recomputes live. |
| Visual / Meaning  | Toggle enables the feature; the model row shows `not-installed → downloading → installed                                                                                                                                                                                                                                                                  | error`driven by`get_model_status`/`save_model_chunk`. Progress updates per chunk; `Cancel` aborts and deletes the partial file. Licence line opens the source URL externally. |
| Indexing          | OneDrive toggle and workers stepper persist immediately (stepper clamps 1…logical processors, arrows + PageUp/PageDown, values entered as Latin digits). `Re-index now` / `Rebuild…` call the backend and report progress inline; `Clear` is disabled while the cache is empty and confirms before wiping.                                                |
| About             | `Open data folder` / `Open log` call `open_data_folder` / `open_log` (backend), falling back to an inline `Not available in this build` message.                                                                                                                                                                                                          |
| Language & region | Language select (English / हिन्दी / العربية), region select (formats only), direction is derived (never user-set), live preview line uses the selected locale's own number/date/size formats. Applies instantly to **all** open windows (settings value `language`/`region` is shared state).                                                              |

## 6. Internationalization contract

### 6.1 Locales

| Locale                          | Direction | Status                                           |
| ------------------------------- | --------- | ------------------------------------------------ |
| `en` (default, `en-US` formats) | LTR       | complete                                         |
| `hi` (`hi-IN`)                  | LTR       | complete (launch locale per `docs/i18n-plan.md`) |
| `ar` (`ar-EG`)                  | **RTL**   | complete (proves directionality path)            |

UI language and region are **separate settings**: `language` picks the catalog + `lang` attribute,
`region` only influences `Intl` formatting (`new Intl.Locale(lang, { region })`).
Locale negotiation: saved value → `navigator.language` → `en`.

### 6.2 Catalogs and message format

- Flat typed catalogs (`src/lib/i18n/locales/*.ts`); `MessageKey` is derived from the English
  catalog so a missing translation is a **compile error**, not a silent fallback.
- Placeholders `{name}`; plurals use per-locale LDML forms selected by `Intl.PluralRules`:

  ```ts
  'folders.images': { one: '{count} image', other: '{count} images' }        // en
  'folders.images': { one: '{count} छवि', other: '{count} छवियाँ' }           // hi
  'folders.images': { zero: '…', one: '…', two: '…', few: '…', many: '…', other: '…' } // ar
  ```

- No string concatenation in components: sentences with mixed numbers/sizes are single messages
  with placeholders (word order differs across locales).
- **Never** translate: file paths, model ids, URLs, key names on physical keys (`Win`, `Ctrl`),
  or OCR output.

### 6.3 Regional formatting (`src/lib/i18n/format.ts`)

| Value       | API                                         | Example (`en-US` / `hi-IN` / `ar-EG`) |
| ----------- | ------------------------------------------- | ------------------------------------- |
| Counts      | `Intl.NumberFormat`                         | `250` / `250` / `٢٥٠`                 |
| Byte sizes  | number + localized unit, NBSP               | `391 MB` / `391 MB` / `٣٩١ م.ب`       |
| Dates       | `Intl.DateTimeFormat` `dateStyle: 'medium'` | `Oct 3, 2026`                         |
| Date + time | `dateStyle: 'medium', timeStyle: 'short'`   | `Oct 3, 2026, 6:06 PM`                |
| Relative    | `Intl.RelativeTimeFormat`                   | `3 days ago`                          |
| Percent     | `Intl.NumberFormat` `style: 'percent'`      | `95%`                                 |

Number **inputs** (parallel workers) stay Latin digits for editability; all _display_ values go
through the formatters.

### 6.4 Directionality

- `dir` comes from the catalog meta (`ar` → `rtl`), set on `<html>` alongside `lang` by the
  `I18nProvider`; windows each mount the provider so every window flips together.
- Logical CSS only (§4). Focus rings, shadows and the progress fill need no RTL overrides.
- Bidi safety: file paths and URLs are wrapped in `<bdi dir="ltr">` — a Windows path inside an
  RTL sentence must not reorder.
- Keyboard behaviour mirrors: arrow keys follow the writing direction in selects/steppers.

### 6.5 Other localization considerations

- **Fonts**: system stack; Arabic/Hindi need no webfont on Windows/macOS/Linux targets
  (`Segoe UI`, `system-ui` fall back per-script automatically).
- **String growth**: buttons use `min-w` + padding, never fixed widths; the hub rows wrap
  descriptions at `max-w` (German +30 %).
- **Accessibility**: every control has an `aria-label` from the catalog; toggles expose
  `aria-checked` and the visible `On`/`Off` word (colour-independent); `aria-pressed` on modifier
  chips; `role="progressbar"` with `aria-valuenow/min/max` + localized `aria-valuetext`.
- **Dates in tests** are fixed (`Date` injected) so locale output is deterministic.
- **Pseudo-localization** check (manual): `t()` with a `qq` pseudo catalog doubles strings and
  adds accents to catch hard-coded text — see `src/lib/i18n/i18n.test.ts` key-parity test.

## 7. Known gaps / what the UI assumes

| Item                                                                                          | State                                                                                                                                           | Contract                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Visual / semantic search                                                                      | Implemented as opt-in Jina remote ranking; local/offline CLIP/EmbeddingGemma ranking is missing                                                 | Toggles `visual_search_enabled` / `meaning_search_enabled` are read by the Rust Jina indexer (`src-tauri/src/jina/`); image-as-query search is documented in `visual-groups-and-image-search.md` |
| Model downloads                                                                               | Implemented in the backend (`commands/models.rs`): real on-disk progress, chunked `save_model_chunk`                                            | CLIP ViT-B/16 is downloadable; `embeddinggemma-2-text` is intentionally **not** (repo id unverified in the reference material) — provenance text, no link, no button                             |
| `set_search_hotkey`, `open_data_folder`, `open_log`, `get_app_paths`, `get_supported_locales` | Implemented (`commands/settings.rs`, `commands/app.rs`, `i18n.rs`)                                                                              | `get_settings` injects the effective accelerator under `search_hotkey`                                                                                                                           |
| Shortcut conflict detection ("checked against shortcuts other apps already use")              | **Missing**                                                                                                                                     | The status line reports the registered chord; conflict wording is shown when the backend rejects a chord                                                                                         |
| Start-with-Windows autostart                                                                  | **Missing** (needs OS autostart registration)                                                                                                   | Toggle persists the intent via `set_setting`                                                                                                                                                     |
| OneDrive hydration                                                                            | **Missing**                                                                                                                                     | Toggle persists the intent                                                                                                                                                                       |
| Model download network access                                                                 | Model downloads are user-initiated and streamed through the webview; Rust `reqwest` is also present for the separate Jina/sharing network paths | The model-download flow downloads only selected model assets; Jina ranking and Supabase gallery upload are distinct outbound features                                                            |

### 7.1 Deviations from the reference screenshots (deliberate)

1. **Privacy copy.** The reference product is fully local and its rows say "Runs
   entirely on this PC". SnapFind's visual/meaning toggles enable the Jina cloud
   ranking path, which uploads image previews / recognised text
   (`src-tauri/src/jina/indexer.rs`). Claiming local-only would be false, so all
   three locales state what is sent and when; `about.desc` says images stay on
   this PC while the AI options are opt-in.
2. **EmbeddingGemma row** has no Download button and no link (backend registry:
   `downloadAvailable: false`, unverified URLs).
3. **Model sizes use decimal megabytes** ("391 MB") because model hubs list them
   that way and the backend stores `391_000_000`; the thumbnail cache keeps
   1024-based units.
4. **Two extra sections** — "Advanced" (the opt-in Jina panel plus on-device
   model setup) and "Account" — exist in this app but not in the screenshots;
   they get the same row → window treatment.
5. **Shared controls** (`SettingRow`, `ToggleSwitch`) standardize spacing and put
   the On/Off word with the switch. Every cue from the screenshots is present:
   icon column, title + muted description, trailing control, chevron,
   accent/green/grey semantics, thin progress bar, chip-style shortcut editor,
   destructive two-step remove, disabled `Clear` on an empty cache.

## 8. Implementation map

| File                                             | Role                                                                                                                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/lib/i18n/types.ts`, `locales/{en,hi,ar}.ts` | Typed catalogs, locale metadata (incl. `dir`)                                                                                                                                                                                  |
| `src/lib/i18n/format.ts`                         | `Intl`-based number/date/time/relative/bytes/percent                                                                                                                                                                           |
| `src/lib/i18n/index.tsx`                         | `I18nProvider`, `useI18n()`, `t()` with plurals + interpolation, `<html lang dir>` sync                                                                                                                                        |
| `src/tauri/settings-windows.ts`                  | Window label, hash routing (`parseSettingsRoute`), `openSettingsWindow`, `currentSettingsKind`, `settingsWindowTitle`, `SETTINGS_FOCUS_EVENT`, `SETTINGS_NAVIGATE_EVENT`, `openExternal`                                       |
| `src/state/i18n.ts`                              | Locale persistence + cross-window sync event                                                                                                                                                                                   |
| `src/state/model-downloads.ts`                   | Model download state machine (backend-fed, degrades)                                                                                                                                                                           |
| `src/components/ui/icons.tsx`                    | Inline SVG glyphs (no new dependency)                                                                                                                                                                                          |
| `src/components/settings/controls/`              | `SettingRow`, `ToggleSwitch`, `NumberStepper`, `ProgressBar`, `ShortcutPicker`, `ModelDownloadCard`, `FolderRow`, `SettingsButton`                                                                                             |
| `src/components/settings/windows/HubWindow.tsx`  | Settings hub: one option row per section, each routing the settings window to that section                                                                                                                                     |
| `src/components/settings/windows/*.tsx`          | One component per section (general, folders, visual, meaning, faces, advanced, account, indexing, language, about)                                                                                                             |
| `src/components/settings/SettingsWindowHost.tsx` | Hash/label router that mounts the hub or a section, and applies `settings://navigate` + window titles                                                                                                                          |
| `src/main.tsx`                                   | Mounts host vs. `App` per window label, wraps `I18nProvider`                                                                                                                                                                   |
| `src/App.tsx`                                    | Gear button in the main window opens the hub                                                                                                                                                                                   |
| `src-tauri/capabilities/default.json`            | `settings*` labels + `core:webview:allow-create-webview-window`, `core:webview:allow-get-all-webviews`, `core:window:allow-show`, `core:window:allow-set-focus`, `core:window:allow-set-title`, `core:window:allow-unminimize` |
| `src-tauri/src/lib.rs`                           | `tauri-plugin-single-instance` (one process) + `focus_existing_window`                                                                                                                                                         |

Tests: `src/lib/i18n/i18n.test.tsx` (key parity, plurals, interpolation, formatting,
RTL), `src/tauri/settings-windows.test.ts` (routing, in-place section switching, create vs.
focus-and-retarget),
`src/components/settings/windows/HubWindow.test.tsx` (every option row routes to its
section), `src/state/model-downloads.test.ts` (verified IPC contract).

## 9. Verification

Run from `SnapFind/`: `npm run typecheck`, `npm run test`, `npm run lint`, `npm run format:check`,
and `cd src-tauri && cargo check` (validates the capability file against the real ACL). See the
session report for results.

---

## 10. Implemented deltas (2026-11-23)

Keeping the hub honest after using it for a while:

| Change                                                                                      | Why                                                                                                                                         |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Section windows keep their own title (`SnapFind Settings - Advanced`)                       | The hub used to pass the generic app title, so two open settings windows looked identical in the taskbar.                                   |
| Hub rows carry a **Cloud** / **On this PC** badge and each group has a one-line explanation | Answers "will my photos leave this PC?" before opening anything; the Advanced window is the only cloud-capable one.                         |
| Model pickers in Advanced are collapsed under **Advanced: choose the models**               | Three dropdowns with `677M / 1024d` labels are jargon for a user who just wants search to work better. Defaults are fine for everyone else. |
| `Search by meaning` / `Visual search` rows say the on/off switch also lives in Advanced     | It is the same setting (`meaning_search_enabled`, `visual_search_enabled`); the windows differ only in the local model they manage.         |
