# SnapFind in Figma — status & import

## Target Figma files

### Active editable file (built — Desktop + Foundations + Components complete)

**SnapFind — Settings Hub & Component Library**
https://www.figma.com/design/VAk0DNashKZBBzCqp6bIrT

Created on `team::1654064170455514530` (Mohit Patil's team, Starter plan).
Session: `f3806022-2437-4457-9a5c-787f76fb2897`.

#### Completed inside `VAk0DNashKZBBzCqp6bIrT`

- **Pages (3 / 3 Starter cap):** `00 · Foundations & Components`, `01 · Main Library & Settings`, `02 · Tablet & Mobile`
- **Variables (1 mode/collection Starter cap):**
  - `SnapFind Color Dark` (23 semantic tokens)
  - `SnapFind Color Light` (23 semantic tokens)
  - `SnapFind Metrics` (11 spacing & radius tokens)
- **Text styles (13):** `Inter` + `JetBrains Mono` ramp (`Display/*`, `Heading/*`, `Label/*`, `Body/*`, `Mono/*`)
- **Foundations specimen sheet:** `2:15` (`1440×1424`) on `00 · Foundations & Components`
- **Reusable Component Library:** `4:2` (`1200×1264`) — `Logo/SnapFind`, `Badge` (`Local`/`Optional`), `Toggle` (`On`/`Off`), `Keycap`, `Chip`, `Button` (5 variants), `SegmentedControl`, `NumericStepper`, `SearchBar`, `NavRowCard`, `FolderItemRow`, `PhotoCard`, `IndexingQueueBar`
- **14 Desktop 1440 screens on `01 · Main Library & Settings`:**
  - Main Library: Dark populated (`6:8`), Empty state (`6:188`), Light mode (`6:287`)
  - Settings Hub (`6:467`), Visual search (`6:576`), Search by meaning (`6:640`), Face search (`6:672`)
  - Folders (`7:6`), Indexing (`7:108`), General (`7:162`), Language & region (`7:215`), Account (`7:276`), About (`7:318`), Advanced (`7:357`)

#### Remaining (blocked by Starter MCP tool-call limit)

- `02 · Tablet & Mobile` (`768px` master–detail rail + four `390px` mobile screens) — skipped when Starter quota hit:
  > You've reached the Figma MCP tool call limit on the Starter plan.
  > Upgrade: https://www.figma.com/files/team/1654064170455514530/all-projects?upgrade=mcp_rate_limit_paywall
- Visual screenshot QA (`get_screenshot`) — run after quota resets (or after upgrading).

### Previous read-only file (blank)

https://www.figma.com/design/gM6Qy2518DyvaNgpGAHXp1 (created under `team::1692102479589282872`; read-only for `mohitpatil2522005@gmail.com`).

## What's ready to import: `snapfind-design.html`

Open it in any browser now to review every screen. One toolbar button flips **all frames Dark ↔ Light**
(tokens are CSS variables, exactly the spec values, cross-checked against `SnapFind/src/styles/global.css`
and `SnapFind/src/lib/i18n/locales/en.ts`).

| # | Frame | Spec |
|---|-------|------|
| 00 | Foundations & component library | Token swatches, toggle, slider+CTA, segmented, stepper, shortcut builder, folder row, buttons, badges, search, chips, filters, queue bar |
| 01 | Main library (desktop 1440) | Sidebar 260, header + counter + toolbar, search, mode chips, filter row, photo grid (OCR highlight, % similar, checkbox), indexing queue |
| 02 | Settings Hub | SEARCH & AI / LIBRARY / APP / ADVANCED OPTIONS, mint+amber badges, footer summary |
| 03–12 | Visual, Meaning, Faces, Folders, Indexing, General, Language, Account, About, Advanced | Every card from the prompt, verbatim copy and example values |
| 13 | Tablet 768 | 240px master–detail rail + Visual detail |
| 14 | Mobile 390 | Library + filters bottom sheet + bottom nav; Settings hub (back chevron); Visual (stacked slider, NPU card); Folders (wrapped alias row); mobile mappings (Background indexing, Quick launch/share sheet) |
| 15 | Light mode | Global toggle; same frames, Light tokens |

## Import into the Figma file (when quota allows)

Two routes, in order of fidelity for this deliverable:

1. **Fast — `html_to_figma`** (1 call): POST `snapfind-design.html` with a fresh `promptId`,
   `fileKey: gM6Qy2518DyvaNgpGAHXp1`. Produces editable layers/frames at true 1440/768/390 widths.
   Limitation: layers, not yet a published variable/component library.
2. **Full library — `use_figma`** (several calls, in this order): variables (Dark/Light modes for the
   §2 tokens) → text styles (Inter 32/700, 12/600 overline, 16/600 card, 13/1.45 helper; JetBrains Mono)
   → components (Badge, Toggle, Button, Segmented, Stepper, Slider, ShortcutPicker, NavRow, FolderRow,
   SearchBar, Chip, PhotoCard, QueueBar) → screens above composed from instances.
   Always pass `sessionId` above and `skillNames: resource:figma-use,resource:figma-generate-library,resource:figma-generate-design`.

## Known prototype simplifications

- Icons are text/SVG glyphs in the HTML (◉, ▣, ⌨…) — replace with the real SnapFind icon set
  (`SnapFind/src/components/ui/icons.tsx`) during the `use_figma` pass.
- Account sessions/Delete-account/aspect items beyond the shipped app (snapfind-design 10) follow the
  prompt's design spec, not current code — the shipped `AccountWindow` has status + sign out only.
- Example numbers are the prompt's (5,912 images, 391 MB CLIP, Ctrl+Shift+F, 12 workers).
