# SnapFind in Figma — status & import

## Target Figma file (created)

**SnapFind — Settings Hub & Component Library**
https://www.figma.com/design/gM6Qy2518DyvaNgpGAHXp1

Created via `create_new_file` (design, plan `team::1692102479589282872`, the only plan on the account).
Session: `8799fb5f-4dfe-444e-8aa1-0469df6868f8`.

## Blocker: Figma MCP quota on Starter plan

The first build calls (`get_libraries`, then a minimal `use_figma` font/page probe) were both rejected:

> You've reached the Figma MCP tool call limit on the Starter plan.
> Upgrade: https://www.figma.com/files/team/1692102479589282872/all-projects?upgrade=mcp_rate_limit_paywall

So **no layers have been written into the Figma file yet** — it is currently blank.
Rate limits reset per Figma's schedule (see https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/);
ask the agent to "continue the Figma build" after the reset (or after upgrading) and the import below takes one call.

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
