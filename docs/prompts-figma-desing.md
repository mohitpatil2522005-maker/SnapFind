# UI Design Prompt: SnapFind — Cross-Platform Settings Hub, Sub-Screens & Component Library

## 1. Product Overview & Core Philosophy
Design a complete, responsive, production-grade UI system for **SnapFind** (also branded as *PhotoText Search* in the main library), a privacy-first, local-first visual and OCR photo search application. 
- **Core Value Proposition:** Instant search across thousands of local images by OCR text, semantic meaning, visual similarity, and on-device face recognition.
- **Privacy Architecture:** Emphasize local-first execution ("Your photos stay on this device") with explicit, transparent badges and inline notes whenever optional cloud ranking (Jina AI) is enabled.
- **Target Platforms & Breakpoints:**
  - **Mobile (390 × 844 px):** Single-column layout, 16px outer margins, bottom navigation bar (`Library`, `Search`, `Groups`, `Settings`), full-screen push navigation for settings sub-screens, and bottom sheets for filters/pickers. Touch targets ≥ 44×44 px.
  - **Tablet (768 × 1024 px):** 8-column grid, collapsible left navigation rail, and master–detail split view or overlay sheets.
  - **Desktop (1024 × 768 px & 1440 × 900 px):** Native desktop window framing (Windows/macOS), 240–280px left navigation sidebar on the main app, and a centered single-column container (max-width `960px–1100px`) or master–detail split layout inside `1440px` viewports.

---

## 2. Visual Identity, Color Tokens & Typography
Build both **Dark Mode (Primary)** and **Light Mode** themes using semantic design tokens:

### Dark Mode Palette (Extracted from Reference Screenshots)
- **Canvas Background (Settings):** `#181818` to `#1A1A1A` (neutral deep charcoal)
- **Canvas Background (Main Library):** `#0F111A` (deep midnight navy-slate)
- **Elevated Card / Row Surface:** `#242424` (Settings cards) / `#1A1D29` (Library cards)
- **Card Hover / Interactive Surface:** `#2C2C2C`
- **Card Border / Divider:** `#333333` (1px subtle stroke, corner radius `12px` for cards, `8px` for inputs/buttons, `999px` for pills)
- **Primary Accent (Active Toggles, CTAs, Sliders):** `#78B3F2` (soft sky-blue for settings switches/buttons) and `#6366F1` / `#5B61F6` (indigo-violet for active filter chips and primary actions)
- **Status Badge — Local ("On this PC" / "On device"):** Background `#D6F3E0`, Text `#134E2A` (high-contrast mint pill)
- **Status Badge — Optional ("Optional"):** Background `#F5E6C4`, Text `#5C4312` (warm amber pill)
- **Semantic Status Text:** Success `#4ADE80` (e.g., `Current shortcut Ctrl+Shift+F`), Destructive/Danger `#F28B82` fill with `#3F1311` text (e.g., `Delete face index` button)
- **Typography:**
  - Font Family: Clean geometric sans-serif (`Inter` or `Segoe UI Variable`), plus `JetBrains Mono` / monospace for OCR text overlays, keyboard shortcuts, and API keys.
  - Page Title (`Settings`, `Visual search`, `Folders`): `28px–32px`, Bold (`700`), `#FFFFFF`.
  - Section Overline Headers (`SEARCH & AI`, `LIBRARY`, `APP`, `ADVANCED OPTIONS`): `11px–12px`, SemiBold (`600`), uppercase, letter-spacing `+0.08em`, `#9CA3AF`.
  - Card Title: `15px–16px`, SemiBold (`600`), `#F3F4F6`.
  - Card Description / Helper Copy: `13px`, Regular (`400`), `#9CA3AF`, line-height `1.45`.

### Light Mode Palette
- **Canvas Background:** `#F8FAFC`
- **Card Surface:** `#FFFFFF` with `1px solid #E2E8F0` border and subtle elevation shadow (`0 1px 2px rgba(0,0,0,0.04)`)
- **Primary Text:** `#0F172A`, Secondary Text: `#475569`
- **Accent:** `#2563EB` / `#4F46E5`

---

## 3. Reusable UI Component Library
Create a dedicated, auto-layout component set with variants for Light/Dark and Mobile/Desktop:

1. **App Header & Top Bar:**
   - **Settings Sub-Page Header:** Left-aligned `40×40px` rounded square white app icon (`SnapFind` magnifying-glass-over-frame logo) + `"SnapFind Settings"` title (`18px` SemiBold), right-aligned `< All settings` back link (Desktop) or left-aligned `<` back chevron button (Mobile).
   - **Main Library Header:** App logo + `"PhotoText Search"` + live counter `"5,912 images · 5,908 searchable"`, paired with icon toolbar: Camera/Capture, Add Folder (`+`), Import, Folders, Share/QR, Groups, Faces, Theme Toggle (Sun/Moon), and Settings Gear.
2. **Settings Navigation Row Card (`[19]`):**
   - Full-width rounded card (`12px` radius, `16px 20px` padding).
   - Left stack: Bold title + 1–2 line muted description.
   - Right cluster: Optional status pill (`On this PC` in mint green or `Optional` in warm amber) + subtle right chevron (`>`).
3. **Setting Control Card (`[20]`):**
   - Supports multiple right-side control slots:
     - **Toggle Switch (`[08]`):** Pill toggle (`44×24px`) with state label (`On` / `Off`) centered directly underneath the switch.
     - **Slider + Action Button:** Horizontal track with active fill, circular thumb, percentage/decimal readout (`Currently 80%` or `0.49`), and inline pill CTA (`Group look-alike photos` or `Re-group`).
     - **Segmented Control:** 3-option pill switcher (`System` | `Light` | `Dark`) with active blue highlight.
     - **Numeric Stepper:** Compact input box (`12`) with up/down increment arrows and sub-label (`12 workers`).
     - **Keycap Multi-Select Shortcut Builder:** Interactive modifier toggle keys (`Win`, `Ctrl`, `Alt`, `Shift` — active keys highlighted in `#78B3F2`) + `+` separator + key dropdown (`F v`), paired with green status text `"Current shortcut Ctrl+Shift+F"`.
4. **Watched Folder Item Row (`[10]`):**
   - Horizontal card (`12px` radius) containing:
     - Left: Folder display name (`Screenshots.int`, `Camera Roll`) + image count subtitle (`2,979 images`).
     - Right controls: Editable `in:name` search alias text input (`screenshots.int`), `"Subfolders"` checkbox (`checked` blue square), Folder-open icon button, and Trash/Delete icon button.
5. **Library Search, Filter & Queue Components:**
   - **Search Input (`[04]`):** Full-width rounded search bar (`"Search text in images... (Ctrl+K)"`) with `Ctrl K` kbd badge.
   - **Mode Chips (`[05]`):** Pill row (`Everything` [active], `Written text`, `File name`, `Visual`).
   - **Filter Row (`[06]`):** Dropdowns (`Date: Any time`, `Folder: All folders`, `Source: All sources`) + `Confidence ≥ 0%` slider + Visual Search icon button. On mobile, collapse into a `Filters` button that opens a bottom sheet (`[13]`).
   - **Photo Card (`[09]`):** Dark rounded thumbnail container with top-left multi-select checkbox, bottom footer bar showing folder name (`Screenshots`) and relative timestamp (`13d ago`), plus optional highlighted OCR snippet or `% similar` badge.
   - **Live Indexing Queue Banner (`[14]`):** Persistent bottom bar displaying `"Indexing queue"`, progress text (`5908 / 5912 processed · 4 failed · 0 queued`), purple-blue progress bar, amber inline error message (`Screenshot_2026_0808_090130.jpg: Text processing failed...`), and action buttons (`Start`, `Retry failed`, `Copy diagnostics`).

---

## 4. Complete Settings Screen Inventory (All Views)
Design the **Settings Hub** and every sub-screen in a unified single-window flow:

### 4.0 Settings Hub (Root View)
- **Header:** `"Settings"` + subtitle `"Pick an option to configure it. Every option opens in this one window."`
- **Section 1 — SEARCH & AI** (*"How SnapFind understands your photos and how it searches them."*):
  1. **Visual search:** *"Finds 'network diagram' or 'bar chart' even when the image contains no such words. When this is on, image previews are uploaded to Jina to build the index."* → Badge: `On this PC` `>`
  2. **Search by meaning:** *"'invoice' also finds 'receipt' and 'factura'; 'sign in' finds 'log on'. Works across 100+ languages. When this is on, the text read from your images is uploaded to Jina to build the index."* → Badge: `On this PC` `>`
  3. **Face search:** *"Find every photo of a person. SCRFD-10G and ArcFace from InsightFace buffalo_l run locally — nothing is uploaded."* → Badge: `On this PC` `>`
- **Section 2 — LIBRARY** (*"Where your photos come from and how they are indexed."*):
  4. **Folders:** *"Images in these folders are indexed and watched for new ones. The name is what in:name searches; renaming or removing a folder takes its images out of the index."* `>`
  5. **Indexing:** *"How many images are read at once. More is faster but busier; this PC has 12 logical processors."* `>`
- **Section 3 — APP** (*"Shortcuts, language, account and version information."*):
  6. **General:** *"Opens SnapFind from anywhere. Checked against shortcuts other apps already use."* `>`
  7. **Language & region:** *"Interface language, regional formats for dates, times and numbers, and text direction."* `>`
  8. **Account:** *"Your SnapFind account and local-only mode."* `>`
  9. **About:** *"Find any screenshot or image by the text in it or by what it looks like. Your images stay on this PC; the AI ranking options send text or previews to Jina only when you enable them."* `>`
- **Section 4 — ADVANCED OPTIONS** (*"Optional cloud ranking and on-device model downloads."*):
  10. **Advanced:** *"Optional cloud ranking and on-device model downloads."* → Badge: `Optional` `>`
- **Footer Summary Card:** Muted rounded banner displaying `"13 folders · 5,934 images indexed"`.

### 4.1 Visual Search Sub-Screen
- Card 1: **Search by what images look like** — Description + note `"This on/off switch also appears in Advanced — it is the same setting."` + Toggle (`On`).
- Card 2: **Search with an image** — *"Pick a picture and SnapFind shows the exact match plus look-alike photos, best first. The query image is uploaded to Jina once."*
- Card 3: **Group look-alike photos** — *"Collects photos that look the same (same person, same scene) into named folders. These folders exist only inside SnapFind — your files stay where they are. Name groups from the Photo groups button in the main window."* + Toggle (`On`).
- Card 4: **How alike photos must be** — *"Higher means fewer, more certain groups. Currently 80%."* + Slider (`80%`) + Blue button `"Group look-alike photos"`.
- Card 5: **Model: CLIP ViT-B/16** — *"Installed. 391 MB on this PC. CLIP ViT-B/16 · MIT (OpenAI CLIP) · huggingface.co/Xenova/clip-vit-base-patch16"* (hyperlinked).
- Card 6: **Use the graphics card** — *"Much faster visual indexing through DirectX 12. Falls back to the processor when no suitable GPU is found."* + Toggle (`Off`).

### 4.2 Search by Meaning Sub-Screen
- Card 1: **Search the text in images by what it means** — Multilingual example copy + `"This on/off switch also appears in Advanced — it is the same setting."` + Toggle (`On`).
- Card 2: **Model: EmbeddingGemma 2 (text)** — *"Not installed. One-time 330 MB download from Hugging Face; nothing is uploaded."* + Blue CTA button with download icon: `"Download"`.

### 4.3 Face Search Sub-Screen
- Subtitle: *"Find every photo of a person. SCRFD-10G and ArcFace from InsightFace buffalo_l run locally — nothing is uploaded."*
- Card 1: **Search photos by face** — Privacy reassurance + Toggle (`On`).
- Card 2: **Model engine** — *"Two ONNX files, downloaded once and stored locally. SCRFD-10G — face detector · Not downloaded · ArcFace R50 — face matching · Not downloaded"* + `"Download models"` blue button.
- Card 3: **Face index** — Progress readout `"5,828 of 5,938 photos analysed · 0 faces found · 110 photos left"`, full-width blue progress bar, helper caption `"Download the face models first — Settings → Face search."`, and two disabled/secondary buttons: `"Analyse photos"` and `"Re-group"`.
- Card 4: **Same-person strictness** — *"Lower = more matches, higher = stricter matching. People (0)"* + Slider (`0.49`) + `"Re-group"` button.
- Card 5: **Delete face index** — *"Faces, people and names are removed. Your photos are never touched."* + Coral-red button `"Delete face index"`.

### 4.4 Folders Sub-Screen
- Intro copy explaining `in:name` search aliases and live folder watching.
- Vertical stack of watched folder cards (`Screenshots.int`, `new1`, `SHREENSHOTS`, `Camera Roll`, `TELEGRAM CHANNELS AND API KEYS IMAGES`, etc.) with inline alias input, `Subfolders` checkbox, open-folder icon, and delete icon.
- Bottom sticky/footer bar: `"13 folders · 5,939 images indexed"` on the left + primary blue `"+ Add folder"` button on the right.

### 4.5 Indexing Sub-Screen
- Card 1: **Include OneDrive online-only files** — *"Downloads cloud-only images so they can be read. They then take space on this PC until OneDrive frees it."* + Toggle (`Off`).
- Card 2: **Parallel workers** — *"How many images are read at once. More is faster but busier; this PC has 12 logical processors."* + Stepper (`12`, `"12 workers"`).
- Card 3: **Index** — Stats `"5,941 images · 5,908 with text · 113 KB on disk"` + two action buttons: `"Re-index now"` and `"Rebuild..."`.
- Card 4: **Thumbnail cache** — `"113 KB used by 15 previews"` + `"Clear"` button.

### 4.6 General Sub-Screen
- Card 1: **Appearance** — *"Dark, light, or follow Windows."* + Segmented control (`System` | `Light` | `Dark`).
- Card 2: **Keyboard shortcut** — *"Opens SnapFind from anywhere. Checked against shortcuts other apps already use."* + Green status `"Current shortcut Ctrl+Shift+F"` + Key buttons (`Win`, `Ctrl` [active], `Alt`, `Shift` [active], `+`, `F v`). *(On Mobile/Tablet, adapt this card to "Quick Launch & Share Sheet" or "Home Screen Widget").*
- Card 3: **Start with Windows** (Desktop) / **Background Indexing** (Mobile) — *"Starts in the tray when you sign in, ready for the shortcut."* + Toggle (`Off`).

### 4.7 Language & Region, Account, About & Advanced Sub-Screens (Complete the Set)
- **Language & Region:** Interface language dropdown, OCR recognition languages multi-select chips (`English`, `Hindi`, `Marathi`, `Auto-detect`), Date/Time format selector, and RTL/LTR direction info.
- **Account:** Profile card (Avatar, Name, Verified Email, `"Signed in"` badge) OR `"Local-only mode"` toggle banner, active sessions list with `Revoke` buttons, and `Sign Out` / `Delete Account` actions.
- **About:** App version (`v1.4.2`), local SQLite database & privacy manifesto, open-source licenses (`CLIP`, `InsightFace`, `EmbeddingGemma`), `Export Diagnostic Logs`, and `Check for Updates`.
- **Advanced:** Jina AI API Key masked input (`Save`, `Test Connection` with latency pill e.g. `2,557 ms`, `Remove`), synced toggles for `Visual search` and `Search by meaning` with amber cloud-upload privacy notices, embedding model selector, and `Reset All Settings`.
---
## 5. Responsive Adaptation Rules
- **Desktop (`1440px` & `1024px`):** Render inside a crisp dark desktop window frame with standard minimize/maximize/close controls; center settings cards within a `960px` container with generous `16px` vertical spacing between cards.
- **Tablet (`768px`):** Show a persistent or collapsible left settings category rail (`240px`) alongside the active sub-screen detail pane (`master–detail` split view).
- **Mobile (`390px`):**
  - Replace `< All settings` top-right link with a top-left back arrow (`←`) next to the page title.
  - Stack card controls vertically when horizontal space is tight (e.g., place the slider and full-width `"Group look-alike photos"` button below the description; wrap folder alias inputs below the folder title).
  - Replace desktop-only OS controls (`Start with Windows`, `DirectX 12 GPU`, `Ctrl+Shift+F`) with mobile-native equivalents (`Background photo sync`, `Neural Engine / NPU acceleration`, `Share sheet & Quick Tile`) while preserving exact card styling and hierarchy.







  # SnapFind UI Prompt — Part 1: Design System, Core Components & Main App

## 1. Product Overview & Platforms
Design a responsive, production-grade UI system for **SnapFind** (*PhotoText Search*), a privacy-first, local-first visual and OCR photo search app across mobile, tablet, and desktop.
- **Core Capabilities:** Instant search across thousands of local images by OCR text, semantic meaning, visual similarity, and on-device face recognition.
- **Privacy Principle:** Emphasize local-first execution ("Your photos stay on this device") with clear badges and inline disclosures whenever optional cloud ranking (Jina AI) is enabled.
- **Breakpoints:**
  - **Mobile (390 × 844 px):** Single-column layout, 16px outer margins, bottom navigation bar (`Library`, `Search`, `Groups`, `Settings`), bottom sheets for filters/pickers, and ≥ 44×44 px touch targets.
  - **Tablet (768 × 1024 px):** 8-column grid, collapsible navigation rail, and master–detail or overlay sheet layouts.
  - **Desktop (1024 × 768 px & 1440 × 900 px):** Native window framing, 240–280px left navigation sidebar on the main app, and centered containers (`960px–1200px` max-width) with clean spacing.

## 2. Visual Tokens & Typography (Dark & Light Modes)
Provide both **Dark Mode (Primary)** and **Light Mode** tokens:
- **Dark Mode Palette:**
  - Settings Canvas: `#181818` to `#1A1A1A`
  - Main Library Canvas: `#0F111A`
  - Elevated Cards/Rows: `#242424` (Settings) / `#1A1D29` (Library)
  - Hover Surface: `#2C2C2C`
  - Borders/Dividers: `#333333` (`1px` stroke; `12px` card radius, `8px` input/button radius, `999px` pill radius)
  - Primary Accent: `#78B3F2` (settings toggles/buttons) and `#5B61F6` / `#6366F1` (library active filter pills & actions)
  - Status Badges: Mint pill (`#D6F3E0` bg, `#134E2A` text) for `"On this PC"`; Warm amber pill (`#F5E6C4` bg, `#5C4312` text) for `"Optional"`; Success text `#4ADE80` (e.g., `Current shortcut Ctrl+Shift+F`); Destructive button `#F28B82` fill with `#3F1311` text (`Delete face index`).
- **Light Mode Palette:**
  - Canvas `#F8FAFC`, Card `#FFFFFF` with `1px solid #E2E8F0`, Primary text `#0F172A`, Secondary text `#475569`, Accent `#2563EB` / `#4F46E5`.
- **Typography:** Clean geometric sans-serif (`Inter` / `Segoe UI Variable`) + monospace (`JetBrains Mono`) for OCR snippets, file paths, and shortcuts. Page titles `28px–32px` Bold (`700`), section overlines `11px–12px` SemiBold uppercase (`+0.08em` tracking), card titles `15px–16px` SemiBold, helper copy `13px` Regular (`1.45` line-height).

## 3. Reusable UI Components & Main Library Screens
Build auto-layout components with Light/Dark and Mobile/Desktop variants:
- **Top Bars:** Settings header (`40×40px` SnapFind icon + `"SnapFind Settings"` + `< All settings` link) and Main Library header (`"PhotoText Search"` + `"5,912 images · 5,908 searchable"` + action icons: capture, add folder, import, folders, share/QR, groups, faces, theme toggle, settings gear).
- **Search, Filter & Grid Controls:** Search bar (`"Search text in images... (Ctrl+K)"` with `Ctrl K` badge), mode pills (`Everything`, `Written text`, `File name`, `Visual`), filter dropdowns (`Date: Any time`, `Folder: All folders`, `Source: All sources`), `Confidence ≥ 0%` slider, and responsive photo grid cards with top-left checkbox, folder label (`Screenshots`), and relative timestamp (`13d ago`).
- **Live Indexing Queue Bar:** Bottom diagnostic bar showing `"Indexing queue"`, progress (`5908 / 5912 processed · 4 failed · 0 queued`), progress bar, inline failure message (`Screenshot_2026_0808_090130.jpg: Text processing failed...`), and actions (`Start`, `Retry failed`, `Copy diagnostics`).
- **Core Post-Login States:** Populated library, first-run empty state (`"Import Folders"`), clean folder picker sheet, search results with OCR highlights, visual search matches + missing Jina key card, multi-select bulk bar + Smart Capture rename sheet, and photo detail with OCR overlay + Smart Groups / People tabs.







# SnapFind UI Prompt — Part 2: Complete Settings Hub, Sub-Screens & Multi-Device Rules
Using the exact design tokens, dark/light themes, and reusable components from Part 1, build the complete **SnapFind Settings** experience across desktop, tablet, and mobile:
## 1. Settings Navigation Row & Control Cards
- **Navigation Row Card:** Rounded card (`12px` radius) with bold title + muted description on the left, optional badge (`On this PC` or `Optional`) + `>` chevron on the right.
- **Control Card Variants:**
  - **Toggle Switch:** Pill switch with centered `On` or `Off` label directly underneath.
  - **Slider + CTA:** Slider track with numeric readout (`Currently 80%` or `0.49`) and inline action button (`Group look-alike photos` or `Re-group`).
  - **Segmented Control:** `System` | `Light` | `Dark` selector.
  - **Numeric Stepper:** Number box (`12`) with up/down arrows and `"12 workers"` caption.
  - **Shortcut Builder:** Toggleable modifier keys (`Win`, `Ctrl`, `Alt`, `Shift`) + `+` + key dropdown (`F v`), with green status `"Current shortcut Ctrl+Shift+F"`.
  - **Watched Folder Row:** Folder name + image count on the left; editable `in:name` alias input, `Subfolders` checkbox, open-folder icon, and delete icon on the right.
## 2. Settings Hub & All Sub-Screens
- **Settings Hub:** Title `"Settings"` + `"Pick an option to configure it. Every option opens in this one window."` Grouped under:
  - **SEARCH & AI:** `Visual search` (`On this PC`), `Search by meaning` (`On this PC`), `Face search` (`On this PC`).
  - **LIBRARY:** `Folders`, `Indexing` (`"this PC has 12 logical processors"`).
  - **APP:** `General`, `Language & region`, `Account`, `About` (local privacy & optional Jina AI summary).
  - **ADVANCED OPTIONS:** `Advanced` (`Optional`).
  - **Footer Summary:** `"13 folders · 5,934 images indexed"`.
- **Visual Search:** Toggles for `Search by what images look like` (`On`, with note that it syncs with Advanced) and `Group look-alike photos` (`On`); `Search with an image` info card; `How alike photos must be` slider (`80%`) + `"Group look-alike photos"` button; `Model: CLIP ViT-B/16` (`Installed. 391 MB on this PC` + Hugging Face link); `Use the graphics card` toggle (`Off`, DirectX 12 with CPU fallback).
- **Search by Meaning:** `Search the text in images by what it means` toggle (`On`, multilingual examples + Advanced sync note) and `Model: EmbeddingGemma 2 (text)` (`Not installed. One-time 330 MB download from Hugging Face; nothing is uploaded.`) with `"Download"` button.
- **Face Search:** Local privacy header (`SCRFD-10G` and `ArcFace` from `InsightFace buffalo_l` run locally); `Search photos by face` toggle (`On`); `Model engine` card (`SCRFD-10G` & `ArcFace R50` status + `"Download models"` button); `Face index` progress (`5,828 of 5,938 photos analysed · 0 faces found · 110 photos left`, progress bar, prerequisite note, `"Analyse photos"` & `"Re-group"` buttons); `Same-person strictness` slider (`0.49`) + `"Re-group"` button; `Delete face index` danger button (`"Faces, people and names are removed. Your photos are never touched."`).
- **Folders:** List of watched folder cards (`Screenshots.int`, `new1`, `SHREENSHOTS`, `Camera Roll`, `TELEGRAM CHANNELS AND API KEYS IMAGES`, etc.) with `in:name` alias inputs, `Subfolders` checkboxes, open/delete icons, and bottom bar (`"13 folders · 5,939 images indexed"` + `"+ Add folder"` button).
- **Indexing:** `Include OneDrive online-only files` toggle (`Off`); `Parallel workers` stepper (`12`); `Index` card (`5,941 images · 5,908 with text · 113 KB on disk` + `"Re-index now"` & `"Rebuild..."` buttons); `Thumbnail cache` (`113 KB used by 15 previews` + `"Clear"` button).
- **General, Language & Region, Account, About & Advanced:** `Appearance` (`System` / `Light` / `Dark`), `Keyboard shortcut` (`Ctrl+Shift+F`), `Start with Windows` toggle (`Off`), interface & OCR language/date settings, account / local-only mode card, version & licenses info, and `Advanced` Jina API key + cloud ranking controls.
## 3. Multi-Device Responsiveness
- **Desktop (1024px & 1440px):** Native desktop window frame; centered single-column settings cards (`960px` container) with `16px` vertical gaps.
- **Tablet (768px):** Collapsible left settings category rail (`240px`) paired with the detail pane.
- **Mobile (390px):** Top-left back arrow (`←`) instead of `< All settings`; stacked controls and full-width action buttons; adapt desktop-specific controls (`Start with Windows`, `DirectX 12 GPU`, `Ctrl+Shift+F`) to mobile equivalents (`Background indexing`, `On-device NPU acceleration`, `Quick launch / share sheet`) while keeping identical card hierarchy.```[cite: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

