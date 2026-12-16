# SnapFind design boards (Figma-importable)

The Figma connection used in this session is **read-only** — it can read, export
and comment, but it has no API to create a file or a node. So the design pages
are generated here as **SVG**, which Figma imports directly:

> Figma → **File ▸ Place image…** (or drag the `.svg` onto the canvas).
> Each board arrives as a vector frame you can edit, not a flattened picture.

## Boards

| File | Size | Contents |
| --- | --- | --- |
| `boards/01-foundations.svg` | 1440×1120 | Colour tokens (dark + light) with hex labels, type scale, radius & spacing |
| `boards/02-components.svg` | 1440×1180 | Every control variant: nav row + badges, toggle On/Off, slider + inline CTA, segmented control, stepper, shortcut builder, folder row, danger button |
| `boards/03-settings-hub-desktop.svg` | 1440×1240 | Settings hub in the desktop frame — rail, 960px container, 4 sections, footer summary |
| `boards/04-settings-hub-mobile.svg` | 390×1100 | Hub at mobile width, 16px gutters, bottom nav |
| `boards/05-visual-search-desktop.svg` | 1440×1080 | Visual search sub-screen with slider+CTA, model card, GPU toggle |

`boards/index.html` is a gallery of all five — open it in a browser.

## Why generated, not drawn

`build-boards.mjs` emits every fill, radius, font size and weight from the same
values as `SnapFind/src/styles/global.css`. So the boards cannot drift from the
shipped UI: change a token, re-run `node design/build-boards.mjs`, and the design
pages follow. Hand-drawn files would silently rot.

```
node design/build-boards.mjs      # regenerate boards/ + index.html
```

## Token → board map

| Board label | CSS custom property | Dark value |
| --- | --- | --- |
| settings canvas | `--sf-canvas` (`.sf-settings-surface`) | `#181818` |
| settings card | `--sf-surface-1` | `#242424` |
| settings hover | `--sf-hover` | `#2C2C2C` |
| settings border | `--sf-border` | `#333333` |
| accent (settings) | `--sf-accent` | `#78B3F2` |
| library canvas | `--sf-canvas` (`.dark`) | `#0F111A` |
| library card | `--sf-surface-1` | `#1A1D29` |
| indigo (library) | `--sf-accent` | `#6366F1` |
| local badge | `--sf-badge-local-bg` / `-text` | `#D6F3E0` / `#134E2A` |
| optional badge | `--sf-badge-optional-bg` / `-text` | `#F5E6C4` / `#5C4312` |
| positive | `--sf-positive` | `#4ADE80` |
| danger | `--sf-danger` | `#F28B82` |
| on danger | `--sf-on-danger` | `#3F1311` |

Type scale, as implemented in `SettingsWindowShell.tsx`: page title
`28px`/`700` (mobile) → `32px`/`700` (`md`+), section overline `11px`/`600`
uppercase `+0.08em`, card title `15px`/`600`, helper `13px`/`400` at `1.45`.

## Known deviation from the prompt

The prompt lists one hover surface, `#2C2C2C`. The settings surface uses exactly
that, but the **library** dark theme uses `#272C3F` — a navy-tinted hover chosen
to sit on the `#0F111A` canvas rather than clash with it. Changing it would
recolour every library, gallery and search surface, so it was left alone; see
`docs/ui-audit.md`.
