# Plan: Web UI search bar — always-visible header (analysis & refactor)

**Path:** `.kilo/plans/1795428390111-web-ui-search-header-analysis.md`
**Status:** DRAFT — awaiting user confirmation on open decision below

## Goal
Transform the `web-ui` search experience into a dedicated, always-visible search bar in the app header; remove any hamburger-menu search modal; keep the command palette (⌘K/Ctrl+K), theme toggle, user menu, and folder navigation.

## Key finding — the described "current state" does NOT match the code

The user's premise (search lives in a "Search by text" item under the hamburger, opens a modal, is the only way to search) is **not supported by the source**. Evidence:

- `web-ui/src/components/layout/app-sidebar.tsx` — nav items are `library`, `recent`, `favorites`, `settings`. There is **no** "Search by text" item. The sidebar does have a "Quick search" (⌘K) button that opens the command palette.
- `web-ui/src/components/layout/app-header.tsx` — the hamburger (`Menu` icon, `lg:hidden`) opens a `Sheet` containing `AppSidebar` (navigation drawer), **not** a search modal.
- Grep for `Search by text|search modal|SearchModal|Modal` across `web-ui/src` found **no search modal component**. The only dialog is `CommandDialog` (command palette).
- No `useApp.ts` hook exists; only `web-ui/src/hooks/use-debounce.ts`.

## What already exists and satisfies every requirement

| Requirement | Where it lives | Status |
|---|---|---|
| Always-visible prominent search bar in header | `app-header.tsx:75-106` — `<Input value={query} placeholder='Search the text inside your images…' aria-label='Search images by text'>` with search icon, clear button (query non-empty), ⌘K button (query empty), Escape clears | Done |
| Remove old search modal | No search modal exists to remove | Done (nothing to delete) |
| Keep command palette ⌘K / Ctrl+K | `app-shell.tsx:57-65` (global keydown listener) + `CommandDialog` at `app-shell.tsx:164-222` | Done |
| Keep theme toggle | `app-header.tsx:50-51` (`setTheme`) | Done |
| Keep user menu | `app-header.tsx:118-143` (avatar `DropdownMenu`) | Done |
| Keep folder navigation | `app-sidebar.tsx` + `app-shell.tsx` `filters.folder` wiring | Done |
| Search → results → highlighting | `query` state in `app-shell.tsx:41`, debounced 150ms via `useDebounce` (`app-shell.tsx:53`), `lib/search.ts` `searchImages`, `LibraryView`, `image-card.tsx:50-51` via `lib/highlight.ts` | Done |

## Conclusion

The required refactor is **already implemented**. No code changes are strictly required to meet the stated requirements.

## Open decision (needs user confirmation — exactly one)

**A. Finalize as validation/no-op.** Confirm the existing implementation satisfies the request; run typecheck/lint/test/format as evidence; document completion. **[RECOMMENDED]**

**B. Proceed with visual refinements.** Make the header search bar draw more attention / simplify header layout (e.g., adjust the `max-w-xl` container or visual weight in `app-header.tsx`), then validate. Only choose this if the existing prominence is deemed insufficient.

No new dependencies, no DB/schema changes, no Tauri command changes. `web-ui` is a Next.js 15 + React 19 prototype with mock data (not the shipped Tauri app); per AGENTS.md, changes to `web-ui/` are an "ask first" category — this analysis task is explicitly authorized by the user.

## Validation plan (run after decision)

From `web-ui/`:
- `npm run check-types` — `tsc --noEmit`
- `npm run lint` — ESLint
- `npm run test` — Vitest (note: no colocated `*.test.*` files currently exist for header/search)
- `npm run format:check` — Prettier

## Files that would change (only if option B)

- `web-ui/src/components/layout/app-header.tsx` — search-bar prominence/layout
- Possibly `web-ui/src/components/layout/app-shell.tsx` — header layout

## Open questions / risks
- None blocking. The sole uncertainty is option A vs. B above.
