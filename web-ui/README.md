---
title: "SnapFind Web UI"
description: "Next.js 15 + React 19 prototype UI for SnapFind, running on mock data without a Tauri backend."
status: partial
last_updated: 2026-11-21
tags: [web-ui, nextjs, react, prototype]
---

# SnapFind Web UI

## Table of contents

- [Overview](#snapfind-web-ui)
- [Run locally](#run-locally)
- [Scripts](#scripts)
- [Structure](#structure)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Notes](#notes)

A standalone, production-style interface for **SnapFind** (local-first OCR image
search), built by following the conventions of
[shadcn/studio](https://github.com/shadcnstudio/shadcn-studio):

- **Next.js 15 App Router + React 19**
- **Tailwind CSS v4** with OKLCH CSS variables and `@theme inline`
- **shadcn/ui "new-york"** style, configured through `components.json`
- Radix primitives, `class-variance-authority`, `cn()` from `clsx` + `tailwind-merge`
- `lucide-react` icons, `next-themes`, `sonner` toasts, `cmdk` command palette
- `@/*` path aliases, single quotes, no semicolons (Prettier)

The app runs entirely on realistic mock data — no Tauri backend required.

## Run locally

```bash
npm install
npm run dev
```

Open <http://localhost:3000>.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the dev server with Turbopack |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run check-types` | `tsc --noEmit` |
| `npm run lint` | Next.js ESLint |
| `npm run format` | Prettier + Tailwind class sorting |

## Structure

```
src/
├── app/
│   ├── globals.css        # Tailwind v4 theme tokens (light/dark)
│   ├── layout.tsx         # Fonts, providers, metadata
│   └── page.tsx           # App shell entry
├── components/
│   ├── ui/                # shadcn-studio component primitives (copy-in)
│   ├── providers/         # Theme + tooltip + toaster providers
│   ├── layout/            # App shell, sidebar, header, command palette
│   ├── library/           # Stats, filters, image grid and cards
│   ├── search/            # Filter bar
│   ├── detail/            # Image detail dialog
│   └── settings/          # Settings tabs
├── hooks/use-debounce.ts
└── lib/
    ├── mock-data.ts       # 16 realistic OCR-indexed images
    ├── search.ts          # Client-side stand-in for FTS5 search
    ├── highlight.ts       # Snippet + `<mark>` helpers
    ├── types.ts
    └── utils.ts           # cn()
```

## Keyboard shortcuts

- `⌘/Ctrl + K` — command palette (recent searches + actions)
- `Esc` in the search field — clear the query

## Notes

This is a UI prototype. Search, import, sync, and OCR actions are simulated with
toasts; the Rust/Tauri search backend lives in `../src-tauri/src/db/search.rs`.
