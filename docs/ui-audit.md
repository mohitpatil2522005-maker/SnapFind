# UI audit — design prompt vs. implementation

Audit of the shipped UI against the *SnapFind UI Design Prompt* (§1–§5), done
before changing anything. Conclusion: **the design system was already
implemented**; the work here is a verified mapping plus the gaps that were real.

## Already implemented — verified, no change needed

| Spec item | Where | Verdict |
| --- | --- | --- |
| Dark settings canvas `#181818`, card `#242424`, hover `#2C2C2C`, border `#333333` | `global.css` → `.dark .sf-settings-surface` | exact |
| Accent `#78B3F2`, hover `#5EA3EC` | same block | exact |
| Danger `#F28B82` fill / `#3F1311` text | `--sf-danger` / `--sf-on-danger` | exact |
| Mint badge `#D6F3E0` / `#134E2A`, amber `#F5E6C4` / `#5C4312` | `--sf-badge-*` | exact |
| Library canvas `#0F111A`, card `#1A1D29` | `.dark` | exact |
| Indigo actions `#6366F1` / `#5B61F6` | `.dark` accent / accent-hover | exact |
| Page title `28px` → `32px`, `700` | `SettingsWindowShell.tsx` | exact |
| Section overline `11px`, `600`, uppercase, `+0.08em` | `SettingsWindowShell`, `HubWindow` | exact |
| Card title `15px`/`600`, helper `13px`/`1.45` | `SettingRow.tsx` | exact |
| Toggle 44×24 with On/Off word underneath | `ToggleSwitch.tsx` | exact |
| Nav row: title + description, badge + chevron, 12px radius | `SettingRow.tsx` | exact |
| `960px` settings container | `SettingsWindowShell` | exact |
| Tablet rail 240px, collapsible | `TabletSettingsRail` | exact |
| Mobile back chevron; `< All settings` on desktop | `SettingsWindowShell` | exact |
| Mobile bottom nav + safe-area insets | `App.tsx:851` (`md:hidden`) | present |
| Bottom sheets for filters/pickers | `SearchFilters`, `AndroidFoldersSheet` | present |
| Indexing queue bar with retry/diagnostics | `OcrQueuePanel` | present |
| All 11 settings screens | `SettingsWindowHost` router | present |
| Hub copy, 4 group blurbs, badges, footer summary | `HubWindow` + `en.ts` | exact |
| Control library (slider, segmented, stepper, shortcut, folder row, progress, model card) | `settings/controls/*` | present |

## Gaps that were real — fixed in this branch

### 1. Desktop-only controls shown on mobile hosts

The prompt (§4.6, §5) requires the General and Visual-search cards to adapt on
mobile. `GeneralWindow` unconditionally rendered the `Ctrl+Shift+F` picker and
"Start with Windows", and `VisualSearchWindow` said "Use the graphics card /
DirectX 12" — none of which exist on Android/iOS.

Fixed by `src/lib/platform.ts` (`isAndroid`, `isIos`, `isMobileUi`, `isDesktopUi`)
and host-adaptive copy:

| Card | Desktop | Mobile |
| --- | --- | --- |
| Shortcut | "Keyboard shortcut" + keycap picker + `Ctrl+Shift+F` status | "Quick launch & share sheet" (no picker) |
| Startup | "Start with Windows" | "Background indexing" |
| Accelerator | "Use the graphics card" (DirectX 12) | "On-device NPU acceleration" |

The underlying settings are **unchanged** — `start_with_windows` and
`gpu_acceleration_enabled` still back both variants, so no data migration and no
new setting ids. The autostart plugin call is guarded, because it is a
desktop-only contract. Six new message keys were added to all 9 locales; the
typed catalog makes a missing translation a compile error.

Detection is UA-based, not `matchMedia`: a narrow *desktop* window is still a
desktop and keeps the hotkey card. Layout adaptation stays in the breakpoints.

### 2. §4.7 "Check for Updates" — the screen had no such control

The prompt lists `Check for Updates` in the About sub-screen. At audit time there was no such
control, because the repository had **no working updater**: `tauri.conf.json` had
no `updater` block and `tauri-plugin-updater` was not a dependency. (Updated 2026-12-30:
`tauri-plugin-updater` is now registered and `plugins.updater` exists with an endpoint,
but `pubkey` is empty so signed in-place updates still do not work.)

Added as an honest **version check** (`src/lib/updater.ts`), not a fake
auto-updater:

| State | When | UI |
| --- | --- | --- |
| `not_configured` | `VITE_SNAPFIND_UPDATE_ENDPOINT` unset (every build today) | "No update server is configured for this build, so nothing was checked." — **no network request is made** |
| `up_to_date` | manifest version ≤ running version | "You are on the newest version (x.y.z)." |
| `available` | manifest version newer | "Version x.y.z is available." (accent-coloured) |
| `error` | transport/HTTP/parse failure | "Could not check for updates: …" (danger-coloured) |

`compareVersions` orders numerically (`0.10.0 > 0.9.0`), tolerates a `v` prefix
and ignores pre-release suffixes. 12 unit tests pin every branch, including the
guarantee that an unconfigured build never calls `fetch`.

**Still genuinely missing:** actual in-place updating. That needs
`tauri-plugin-updater` plus an owner-held signing key — credential-blocked, so it
is not claimed as done. The button cannot install anything today, and says so.

Config is read from a Vite env var (`.env.example`). The rest of the codebase
bakes owner secrets through Rust `option_env!`; only `updateEndpoint()` would
change if an owner prefers that route.

## Deliberate deviation

The prompt gives a single hover surface, `#2C2C2C`. The settings surface honours
it exactly, but the **library** dark theme uses `#272C3F`. That is a navy-tinted
hover that sits on the `#0F111A` canvas; `#2C2C2C` is a neutral grey and reads as
a dead patch against navy. Changing it would recolour every library, gallery,
search and selection surface (30+ `sm:`/`md:` sites) for a 5-unit hue shift, so
it was left as-is. Revisit only as a deliberate library-theme decision.

## Not a defect

The prompt mentions a collapsible rail for tablet and a *centered single column*
for desktop 1440. The rail is `md:flex lg:hidden` on purpose: at `lg`+ the
settings column is centred at 960px with no rail, exactly as §5 specifies. The
low `lg:` usage count in this area is that decision, not missing work.

## Follow-ups worth doing separately

- The hub's footer summary is `14px` where the prompt's helper scale is `13px`
  (cosmetic; left alone to avoid touching every locale's line length).
- Desktop `1440` could widen the container toward the allowed `1100px`; kept at
  `960px` because that is what §5 asks for.
