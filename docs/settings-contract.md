---
title: "Settings Interface Contract"
description: "Element-by-element inventory of the settings screens, the single settings window and its hash routing, the IPC commands behind every control, and the internationalization rules the settings UI must satisfy."
status: reference
last_updated: 2026-11-21
tags: [settings, windows, i18n, rtl, tauri, contract]
---

# Settings interface contract

Cross-layer contract for the SnapFind settings interface: a **hub** that lists
every settings option and a **section route** (`#/settings/<section>`) inside the
same settings window that holds the configuration controls. There is exactly one
settings window, so opening option after option never stacks windows. This document is the shared reference between the
renderer (React) and the backend (Rust) — the renderer implements what is
described here, the backend provides the commands listed here.

The screens analysed here are the settings screens of **Glimpse**, an external
product used as inspiration/reference for this interface. No SnapFind code,
branding or asset was copied from it; the wording below is re-authored for
SnapFind.

---

## 1. Element inventory

Every visible element of the reference screens, what it does, and the
behaviour it needs in SnapFind.

### 1.1 Window chrome

| # | Element | Cue in the reference | Purpose / typical use | SnapFind behaviour |
|---|---------|----------------------|-----------------------|-------------------|
| 1 | App glyph | Blue rounded square with a magnifier | Identifies the app in the title bar and task switcher | Reuse the SnapFind app icon (`src-tauri/icons/`) |
| 2 | Window title | "Glimpse Settings" in the title bar | Tells the user which window they are in; OS groups it with the app | "SnapFind Settings" — and "SnapFind Settings — <Section>" in section windows |
| 3 | Minimize / maximize / close | Standard Windows controls | Standard window management | Native window decorations; the section window is resizable |

### 1.2 Header

| # | Element | Cue | Purpose | SnapFind behaviour |
|---|---------|-----|---------|-------------------|
| 4 | Page title | Large bold "Settings" | Orients the user | "Settings" (localized) |
| 5 | Entry point | Gear button at the right of the search row in the main window (screenshot 5) | Opens settings without leaving the current search | The main window's gear button opens/focuses the **hub** window |

### 1.3 General section

| # | Element | Cue | Purpose | Behaviour |
|---|---------|-----|---------|-----------|
| 6 | Section heading | "General" | Groups app-wide options | Localized heading; sections are rendered in a fixed order |
| 7 | Keyboard icon | Outline glyph at the start of the card | Scanability | Decorative — `aria-hidden` |
| 8 | "Keyboard shortcut" title + description | "Opens … from anywhere. Checked against shortcuts other apps already use." | Explains what the shortcut does | Localized |
| 9 | Green "Current shortcut" label | Success-green text | Confirms the *active* binding, distinguishing it from the editable chips | Localized, success color |
| 10 | Modifier chips | `Win` (active, blue), `Ctrl` (inactive, grey), `Alt` (active, blue), `Shift` (inactive, grey) | Toggle the modifiers of the binding; blue = engaged | Clicking a chip toggles it; active chips use the accent color |
| 11 | "+" separator | Between chips and the key | Separates modifiers from the key | Static |
| 12 | Key dropdown | Select showing `S` with a chevron | Choose the non-modifier key | Native `<select>` with the letter keys |
| 13 | Power icon | Outline glyph | Scanability | Decorative |
| 14 | "Start with Windows" + toggle + "On" | Blue switch with the word "On" beside it | Launch the app at sign-in | Toggle writes `start_with_windows`; the label shows the state as a word (not only colour) |
| 15 | Toggle state text | "On" / "Off" beside the switch | Colour-blind-safe state, and doubles as the accessible name | Localized `common.on` / `common.off` |

### 1.4 Folders section

| # | Element | Cue | Purpose | Behaviour |
|---|---------|-----|---------|-----------|
| 16 | Section description paragraph | "Images in these folders are indexed and watched …" | Explains the semantics of the list (indexed, watched, `in:name` search) | Localized |
| 17 | Folder icon | Outline folder glyph | Row affordance | Decorative |
| 18 | Folder path + image count | `C:\Users\…\Screenshots` / `178 images` | Primary identity and size of the indexed set | Path is never localized; the count uses the locale number format |
| 19 | Name field | Text input holding the search name (`screenshots`) | The name used by `in:name` searches; renaming changes what the folder is called in searches | Editable input persisted per folder; shown as the slug |
| 20 | "Subfolders" checkbox | Blue checked box with a text label | Include nested folders in the index | Persisted per folder |
| 21 | Open-folder icon button | Outline folder-open glyph | Reveal the folder in the OS file manager | Opens the path with the opener plugin |
| 22 | Trash icon button | Outline trash glyph | Stop indexing the folder and drop its images from the index | Icon-only destructive action; needs a confirm step in the implementation |
| 23 | Summary line | `3 folders · 250 images indexed` | Aggregate state | Localized, plural-aware, locale-formatted numbers |
| 24 | "+ Add folder" button | Accent filled button with a plus | Choose a folder to index | Opens the native directory picker |

### 1.5 Visual search section

| # | Element | Cue | Purpose | Behaviour |
|---|---------|-----|---------|-----------|
| 25 | Section heading | "Visual search" | Groups the CLIP features | Localized |
| 26 | Eye icon | Outline glyph | Scanability | Decorative |
| 27 | "Search by what images look like" + description + toggle | "Finds "network diagram" or "bar chart" even when the image contains no such words. Runs entirely on this PC." | Master switch for visual (CLIP) search | Toggle writes `visual_search_enabled` |
| 28 | Model card | Download glyph, "Model: CLIP ViT-B/16" | Names the model the feature needs | Model id `clip-vit-base-patch16` |
| 29 | Model state line | "Not installed. One-time 391 MB download from Hugging Face; nothing is uploaded." | Tells the user the size and that nothing leaves the machine | Localized; the size uses the locale number format |
| 30 | Source line | Cyan link "CLIP ViT-B/16 · MIT (OpenAI CLIP) · huggingface.co/Xenova/clip-vit-base-patch16" | License and provenance | Localized pattern, model name and repo id verbatim; opens the source page |
| 31 | Progress bar | Blue fill on a grey track | Download progress | Width = `downloadedBytes / totalBytes` from the backend, never a fake value |
| 32 | Progress caption | `133 MB of 391 MB` | Numeric progress | Localized with `Intl.NumberFormat` (unit `megabyte`) |
| 33 | "Cancel" button | Neutral filled button on the right of the model card | Stop the download and delete the partial file | Enabled only while a download is running |
| 34 | Chip icon + "Use the graphics card" | "Much faster visual indexing through DirectX 12. Falls back to the processor when no suitable GPU is found." | Use the GPU for embeddings | Toggle writes `gpu_acceleration_enabled` |

### 1.6 Search by meaning section

| # | Element | Cue | Purpose | Behaviour |
|---|---------|-----|---------|-----------|
| 35 | Section heading | "Search by meaning" | Groups the semantic-search features | Localized |
| 36 | "AA" glyph | Text glyph | Scanability | Decorative |
| 37 | "Search the text in images by what it means" + toggle | ""invoice" also finds "receipt" … Works across 100+ languages. Runs entirely on this PC." | Master switch for semantic search | Toggle writes `meaning_search_enabled` |
| 38 | Model card | "Model: EmbeddingGemma 2 (text)", 330 MB, progress bar, caption, "Cancel" | Same pattern as the CLIP card | Model id `embeddinggemma-2-text` |

### 1.6a Face search section

Route `#/settings/faces`. Face templates are biometric data, so the switch is off
by default, the two model files are only fetched by an explicit click, and the
index can be deleted at any time. An already-downloaded model **is** loaded
automatically (app start and whenever the section opens).

| #   | Element | Cue | Purpose | Behaviour |
| --- | ------- | --- | ------- | --------- |
| F1 | Face icon + "Search photos by face" + toggle | "Face search is off. Turn it on to index the faces in your photos; you can delete the face index at any time." | Master switch | Toggle writes `face_search_enabled`; turning it off unloads the ONNX sessions |
| F2 | Privacy line | "Face templates stay in the local database on this PC. No photo or template is uploaded." | Reassurance | Static, localized |
| F3 | Model icon + "Model engine" | Per-file state (`SCRFD-10G — … · ArcFace R50 — …`), progress bar, licence, `~40 MB` memory note | Download / load / unload the ONNX files | "Download models" only when a file is missing; otherwise "Load models" or "Unload". Status word: `Checking…`, `Installed — load to use`, `Loading…`, `Loaded ✓` |
| F4 | Layers icon + "Face index" | `{scanned} of {total} photos analysed · {n} faces found · {n} photos left` + progress | Run/stop the local indexer | "Analyse photos" disabled until both files are installed and the switch is on; "Re-group" re-clusters People |
| F5 | "Same-person strictness" slider | `0.36` (0.20–0.70) | Cluster threshold | Applying writes `face_person_threshold` and re-clusters; People count shown underneath |
| F6 | Trash icon + "Delete face index" | "Faces, people and names are removed. Your photos are never touched." | Wipe the biometric index | Two-step confirm that resets after 5 s |

### 1.7 Indexing section

| # | Element | Cue | Purpose | Behaviour |
|---|---------|-----|---------|-----------|
| 39 | Section heading | "Indexing" | Groups indexing/storage options | Localized |
| 40 | Cloud icon + "Include OneDrive online-only files" (+ toggle, "Off") | "Downloads cloud-only images so they can be read. They then take space on this PC until OneDrive frees it." | Hydrate cloud placeholders before indexing | Toggle writes `one_drive_placeholders_enabled` |
| 41 | Pulse icon + "Parallel workers" | "How many images are read at once. More is faster but busier; this PC has 12 logical processors." | Concurrency of the indexer | Numeric stepper with up/down chevrons; writes `parallel_workers`; the processor count is factual host data |
| 42 | Books icon + "Index" | `253 images · 214 with text · 0 visual · 0 by meaning · 0 unreadable · 8 MB on disk` | Current state of the index | Built from live stats; localized, plural-aware, locale-formatted |
| 43 | "Re-index now" / "Rebuild…" buttons | Two buttons at the right | Re-run indexing / rebuild the index from scratch | Separate destructive-ish actions; "Rebuild…" asks for confirmation |

### 1.8 About section

| # | Element | Cue | Purpose | Behaviour |
|---|---------|-----|---------|-----------|
| 44 | Logo tile | Accent rounded square with the app glyph | Brand anchor | Reuse the app icon as an image |
| 45 | Version line | "Glimpse 0.6.0" → "SnapFind 0.1.0" | Which build is running | Version from the Tauri config |
| 46 | Tagline | "Find any screenshot or image by the text in it or by what it looks like. Everything stays on this PC." | What the app does, and the privacy promise | Localized |
| 47 | "Open data folder" / "Open log" buttons | Two buttons | Reveal the database / logs in the OS file manager | Uses the opener plugin |

### 1.9 Cross-cutting visual cues

| Cue | Meaning | Rule |
|-----|---------|------|
| Dark card on a darker page | Grouping | Cards are `rounded-xl` surfaces, one per option |
| Icon at the start, control at the end | Reading order | Icon is decorative, control is the last child (RTL flips this) |
| Accent blue for active state | State | Accent color is used for engaged chips, "on" toggles, filled buttons, links and progress fill |
| Green for "Current shortcut" | Confirmation | Success color is reserved for statements that something is currently true |
| Grey/neutral buttons for secondary actions | Hierarchy | Primary = accent filled; secondary = neutral filled; tertiary = outline |
| Word next to every toggle | Accessibility | State is never conveyed by color alone |

---

## 2. Window model

```
main window (library + search)
  └── [gear] ──► settings window (label `settings`, hash-routed)
                       ├── #/settings/hub
                       ├── #/settings/general
                       ├── #/settings/folders
                       ├── #/settings/visual
                       ├── #/settings/meaning
                       ├── #/settings/faces
                       ├── #/settings/advanced
                       ├── #/settings/account
                       ├── #/settings/indexing
                       ├── #/settings/language
                       └── #/settings/about
```

| Rule | Detail |
|------|--------|
| Labels | One webview label, `settings`; the section is the hash `#/settings/<sectionId>`. Section ids: `general`, `folders`, `visual`, `meaning`, `faces`, `advanced`, `account`, `indexing`, `language`, `about` (legacy `settings-<sectionId>` labels still map; `ai` is a legacy alias for `advanced`) |
| Focus-or-create | Clicking an option must **focus the existing settings window and navigate it** (`settings://navigate`), never open a second one |
| Independence | A section window owns its controls; closing it must not affect the hub or the main window |
| Persistence | Settings live in the `settings` table, so every window sees the same values |
| Cross-window sync | A change made in a section window is visible in the hub and in other windows the next time they read the settings |
| Recovery | If a section window is closed and reopened, it re-reads the persisted values — no state is kept only in memory |

---

## 3. IPC contract

All calls go through `src/tauri/commands.ts` (repository convention). camelCase
on the wire.

| Command | Args | Returns | Notes |
|---------|------|---------|-------|
| `get_settings` | – | `Record<string,string>` | All persisted settings |
| `set_setting` | `key`, `value` | – | Writes one key |
| `set_search_hotkey` | `shortcut` | – | Validates, persists under `search_hotkey`, re-registers the global shortcut at runtime |
| `get_supported_locales` | – | `LocaleInfo[]` | `{ code, englishName, nativeName, dir, intlLocale, suggestedOcrLanguages }` |
| `get_ocr_language_suggestions` | `uiLocale` | `string[]` | Engine language tags for the locale |
| `list_models` | – | `ModelStatus[]` | `{ id, displayName, totalBytes, downloadedBytes, installed, sourceUrl, downloadUrl, license, downloadAvailable }` |
| `get_model_status` | `modelId` | `ModelStatus` | Real state read from disk |
| `save_model_chunk` | raw body + headers `x-model-id`, `x-offset` | `number` (bytes written) | Appends a download chunk; the backend never downloads anything itself |
| `cancel_model_download` | `modelId` | – | Deletes the partial file |
| `open_data_folder` | – | – | Reveals the app data folder in the file manager |
| `open_log` | – | – | Reveals `<app data>/logs/snapfind.log` |
| `get_app_paths` | – | `{ dataDir, logFile }` | Locations shown in the About window |

### 3.1 Accelerator syntax

The shortcut is stored as an accelerator string (`"Ctrl+Alt+Shift+S"`). The
backend parses `ctrl`, `alt`, `shift`, `win`/`super`/`meta`, `cmd` and
`cmdorctrl`; `cmdorctrl` means **Cmd on macOS and Ctrl elsewhere**, so the
same stored value produces the platform-correct binding. The chips in the UI
show the modifier as the user configured it.

Registering a binding that another application already owns fails, and the
failure is reported back to the settings window as a conflict — that is the
"checked against shortcuts other apps already use" promise.

### 3.2 Persisted setting keys

| Key | Default | Written by |
|-----|---------|-----------|
| `start_with_windows` | `false` | General window |
| `visual_search_enabled` | `false` | Visual search window |
| `visual_grouping_enabled` | `false` | Visual search window (photo groups) |
| `visual_group_threshold` | `0.80` | Visual search window (grouping similarity, 0.55–0.99) |
| `meaning_search_enabled` | `false` | Search-by-meaning window |
| `gpu_acceleration_enabled` | `true` | Visual search window |
| `one_drive_placeholders_enabled` | `false` | Indexing window |
| `parallel_workers` | `6` | Indexing window |
| `search_hotkey` | `CmdOrCtrl+Shift+F` | General window |
| `language` | `en` | Language window |

### 3.3 Model registry (backend-owned)

| id | Display name | Size | License | Source |
|----|--------------|------|---------|--------|
| `clip-vit-base-patch16` | CLIP ViT-B/16 | 391 MB | MIT (OpenAI CLIP) | `huggingface.co/Xenova/clip-vit-base-patch16` |
| `embeddinggemma-2-text` | EmbeddingGemma 2 (text) | 330 MB | Apache 2.0 (Google) | Repository id is truncated in the reference material → `downloadAvailable: false` until it is verified |

Sizes are decimal megabytes, matching how model hubs list them.

---

## 4. Internationalization rules

### 4.1 Locales

`en` and `hi` are the launch locales; `es`, `fr`, `de`, `ja`, `zh`, `ar`, `he`
follow (docs/i18n-plan.md). The locale list with direction and regional tag
comes from the backend so the two processes cannot disagree.

| Rule | Detail |
|------|--------|
| Persisted value | The `language` setting holds the short code (`hi`, not `hi-IN`) |
| Normalization | `en-US`, `EN`, `en_us` all resolve to `en`; unknown values fall back to `en` |
| Fallback | A missing key falls back to English **within the same namespace** |
| Partial locales | A locale without a full catalog still applies its own number/date formats and direction |

### 4.2 Formatting

| Data | Formatter | Example (`en`) | Example (`hi`) |
|------|-----------|----------------|----------------|
| Counts (`253 images`) | `Intl.NumberFormat(locale)` | `253` | `२५३` in Devanagari locales |
| Sizes (`8 MB on disk`) | `Intl.NumberFormat(locale, {style:'unit', unit:'megabyte'})` | `8 MB` | `8 MB` (unit symbols are localized) |
| Progress (`133 MB of 391 MB`) | number + unit formatter | `133 MB of 391 MB` | localized numerals |
| Dates (image dates) | `Intl.DateTimeFormat(locale, {dateStyle:'medium'})` | `Oct 3, 2026` | `3 अक्तूबर 2026` |
| Relative times | `Intl.RelativeTimeFormat(locale, {numeric:'auto'})` | `2 days ago` | `2 दिन पहले` |
| Percentages | `Intl.NumberFormat(locale, {style:'percent'})` | `80%` | `८०%` |

Timestamps stay Unix milliseconds in the database and over IPC — the backend
never formats a date for the user.

### 4.3 Direction (LTR / RTL)

| Rule | Detail |
|------|--------|
| Root attribute | `<html dir="ltr"｜"rtl">` follows the active locale |
| Logical properties | Use `ms-*` / `me-*` / `ps-*` / `pe-*` / `text-start` / `text-end`, never `ml-*` / `mr-*` / `left-*` |
| Icons | Directional glyphs (chevrons, arrows, progress) mirror under RTL |
| Layout order | The icon/label/control row keeps its logical order: leading icon → text → trailing control |
| Untranslated strings | Left-to-right isolates (`\u2066` … `\u2069`) wrap file paths, hashes and model ids inside RTL text |
| Bidirectional text | The Arabic/Hebrew catalogs must not mix Latin words into sentences without isolation |

### 4.4 Copy rules

| Rule | Detail |
|------|--------|
| No concatenation | Build sentences from placeholders: `"{{count}} images indexed"` |
| Plurals | Use `Intl.PluralRules` for counted nouns, not `count === 1` checks |
| Expansion | Allow ~30 % text growth (German, Spanish); no fixed-width truncation of labels or buttons |
| Identifiers | File paths, hashes, model ids and repo ids are never translated |
| Numbers in strings | Only the *value* is localized, never the surrounding template |

### 4.5 Locale ⇄ OCR languages

The UI locale and the OCR languages are independent. Selecting a locale only
*suggests* OCR engine tags (`hi` → `en`, `hi`); the user confirms them, and the
suggestion never changes the OCR configuration on its own.

---

## 5. Accessibility

| Requirement | Detail |
|-------------|--------|
| Keyboard | Every control reachable by keyboard; section windows open with `Enter` and close with `Esc` |
| Focus | Opening a section window moves focus into it; returning to the hub restores focus to the option that was clicked |
| Names | Toggles are labelled by their title; the On/Off word is part of the accessible name |
| Progress | The download bar is a `progressbar` with `aria-valuenow` / `aria-valuetext` |
| Contrast | Text meets WCAG AA against the card surface in both light and dark themes |
| Motion | The progress bar animates only while downloading; `prefers-reduced-motion` disables the transition |

---

## 6. Evidence and current state

Implemented in the backend by this work:

* locale registry with direction, regional tag and OCR-language suggestions
  (`src-tauri/src/i18n.rs`),
* model registry with real on-disk progress and chunked, user-initiated
  downloads (`src-tauri/src/commands/models.rs`),
* runtime re-registration of the global search shortcut
  (`src-tauri/src/commands/settings.rs`, `src-tauri/src/capture/smart.rs`).

**Not implemented** (do not describe as shipped):

* model inference — visual and semantic search still do not run;
* the auto-start ("Start with Windows") behaviour — the setting is persisted
  only;
* GPU acceleration — the setting is persisted only;
* OneDrive placeholder hydration — the setting is persisted only;
* the EmbeddingGemma download URL (source not verified).

---

## 7. Related documents

| Topic | File |
|-------|------|
| Frontend implementation plan for these screens | `docs/settings-windows-plan.md` |
| Internationalization strategy | `docs/i18n-plan.md` |
| OCR engines | `docs/ocr.md` |
| Accessibility | `docs/accessibility-plan.md` |
| Roadmap | `plan.md` |
