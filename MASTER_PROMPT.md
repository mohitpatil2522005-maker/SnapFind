# Master Prompt: Build PhotoText Search (SnapFind)

## Project Overview
**PhotoText Search** (aka **SnapFind**) is a cross-platform (Windows/macOS/Linux/iOS/Android) desktop + mobile app for searching text inside images using local-first OCR.

- **Tauri 2.0** app with **React 18** + TypeScript frontend and Rust backend
- **Freemium model**: Free (1K images), Plus (₹299/mo), Pro (₹899/mo)
- **Local-first OCR**: Windows OCR, Apple Vision, ML Kit, Tesseract
- **Storage**: SQLite + FTS5 with SQLCipher (AES-256 encryption)
- **Optional encrypted sync**: PowerSync + Supabase
- **Cloud OCR fallback**: Azure AI Vision (paid)
## Repository Structure
## Before Editing Checklist
## Conventions
## Boundaries — Do Not Change Without Explicit Task
## Verification Checks
## Completion Evidence (when reporting done)
## Security Notes
## Where to Find More
## Master Prompt for AI Coding Agent

When using this prompt with an AI coding agent, include the following context:

> "You are an AI coding agent tasked with building **PhotoText Search** (aka **SnapFind**), a cross-platform desktop + mobile app for searching text inside images using local-first OCR. The tech stack is Tauri 2.0, React 18, TypeScript, and Rust. Follow the AGENTS.md conventions, patterns, and boundaries defined in the project. Create the app from scratch or add specified features, ensuring all code follows the established conventions."
| Topic | File |
|-------|------|
| Architecture & data model | `docs/design-plan.md` |
| Week-by-week implementation | `docs/implementation-plan.md` |
| Database schema & migrations | `docs/database-plan.md` |
| Testing strategy | `docs/testing-plan.md` |
| Build & release pipelines | `docs/deployment-plan.md` |
| Threat model & compliance | `docs/security-plan.md` |
| Marketing copy | `docs/ad-copy.md` |
| Project index | `docs/README.md` |
- **Local-first**: Images never upload unless user enables cloud OCR (opt-in, paid) or sync (opt-in, Plus)
- **Encryption**: SQLCipher (AES-256) for local DB; TLS 1.3 for all network; Minisign for updater signatures
- **Secrets**: Supabase keys in Vault; Azure key in Vault; code signing certs offline (YubiKey)
- **RLS**: All Supabase tables enforce `user_id = auth.uid()`
- **Privacy**: Telemetry opt-in only (Plausible, no PII); crash reports scrubbed (Sentry, no paths/text)
1. **Behavior changed** — one sentence
2. **Files changed** — list with paths
3. **Commands run** — each with result (pass/fail/output)
4. **Skipped checks** — which and why
5. **Remaining risk** — unresolved assumptions, follow-up tasks
| Check | Command | When |
|-------|---------|------|
| **Rust compile** | `cd src-tauri && cargo check` | After any Rust change |
| **TypeScript types** | `npm run typecheck` | After any TS change |
| **Lint + Format** | `npm run lint && npm run format` | Before PR |
| **Unit tests (Rust)** | `cd src-tauri && cargo test` | After Rust logic change |
| **Unit tests (TS)** | `npm run test` | After TS logic change |
| **Integration (desktop)** | `npm run test:e2e` | After UI/flow change |
| **Full build** | `npm run tauri build` | Before release tag |

**Report**: List each command run and its result. Identify skipped checks and why.
- Authentication / billing / payments (Supabase Auth, Stripe webhooks, tier logic)
- Database migrations (schema changes require migration file + review)
- Public Tauri command signatures (breaking changes need version bump)
- Sync protocol (PowerSync buckets, conflict resolution)
- Cloud OCR pricing / credit deduction
- Code signing / notarization / release pipelines
- Generated files: `src-tauri/target/`, `dist/`, `node_modules/`, `Cargo.lock`
- Secrets: Never commit `.env`, API keys, certificates

#### Ask First
- Adding new Rust / npm dependencies
- Changing file format (e.g., DB schema, config structure)
- Modifying platform-specific code (iOS/Android entitlements, Windows MSIX)
- Refactoring across >3 files

#### Never
- Expose, log, or commit credentials, API keys, or user data
- Expand filesystem, network, or tool access beyond `tauri.conf.json` capabilities
- Disable security features (SQLCipher, TLS, RLS, CSP)
- Skip tests or lint to "save time"

### Frontend (TypeScript/React)
- **State**: Legend-State (`@legendapp/state`) — use `observable`, `computed`, `synced`
- **Components**: Functional, TypeScript strict, colocated tests (`*.test.tsx`)
- **Styling**: Tailwind CSS + Radix UI. No inline styles.
- **Imports**: `@/` alias for `src/`, `@tauri/` for `src-tauri/` bindings
- **Async**: `async/await`, no bare promises. Tauri commands via `invoke()`
- **Error handling**: `Result<T, AppError>` pattern; user-facing errors through `AppError`
- **Events**: Listen via `listen()` from `src/tauri/events.ts` (typed payloads)

### Backend (Rust)
- **Error handling**: `anyhow::Result` internal, `thiserror` for public Tauri command errors
- **Async**: `tokio` with `#[tauri::command]` for IPC
- **Database**: `rusqlite` with `sqlcipher` feature. Migrations in `src-tauri/src/db/migrations/`
- **OCR**: Orchestrator in `src-tauri/src/ocr/orchestrator.rs` — platform engines via `tauri-plugin-device-ai-apis`
- **Serialization**: `serde` with `serde_json` for Tauri IPC
- **Logging**: `tracing` with `tracing-subscriber`; `info!` for user-visible, `debug!` for diagnostics

### Database
- **Schema changes**: Add migration file in `src-tauri/src/db/migrations/` (sequential: `004_*.sql`)
- **Run migrations**: Automatically on app startup via `migrate()` in `migrations.rs`
- **FTS5**: Triggers in `image_search` virtual table — do not edit manually
- **Indexes**: Add via migration; verify with `EXPLAIN QUERY PLAN`

### Testing
- **Unit**: Colocated `*.test.ts` / `*.test.tsx` next to source
- **Integration**: Playwright (desktop) in `tests/integration/`, Appium (mobile) in `tests/mobile/`
- **Fixtures**: `tests/fixtures/` — images, OCR results, search queries
- **Run before done**: Full test suite + lint + typecheck

### Git & Commits
- **Branches**: `feat/`, `fix/`, `chore/`, `refactor/` from `main`
- **Commits**: Conventional (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`)
- **PRs**: Focused, include behavior changed, verification steps, screenshots for UI
- **No direct pushes** to `main` — require PR + CI pass
1. Read the request and identify smallest affected behavior
2. Inspect nearest implementation, test, and repo guidance (AGENTS.md + docs/)
3. Reuse established patterns from `src/lib/`, `src/hooks/`, `src-tauri/src/utils/`
4. State assumptions and ask before changing unclear public contracts
5. Keep changes scoped — one logical change per task
```
phototext-search/
├── src/                    # Frontend (React + TypeScript)
│   ├── components/         # UI components
│   ├── hooks/            # Custom hooks (use-images.ts, use-ocr.ts, use-search.ts, use-sync.ts)
│   ├── lib/              # Core logic (db/, ocr/, sync/, utils/)
│   ├── state/            # Legend-State stores (images.ts, ocr.ts, search.ts, sync.ts)
│   ├── tauri/            # Tauri IPC wrappers (commands.ts, events.ts)
│   ├── styles/           # Tailwind + global CSS
│   ├── App.tsx
│   └── main.tsx
├── src-tauri/             # Backend (Rust)
│   ├── src/
│   │   ├── main.rs       # Entry point
│   │   ├── lib.rs        # Tauri plugin registration
│   │   ├── ocr/          # OCR orchestration
│   │   ├── db/           # SQLite schema, migrations, queries
│   │   ├── commands/     # Tauri commands (images.rs, ocr.rs, search.rs, sync.rs)
│   │   └── utils/        # Hash, image processing, EXIF
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   └── icons/
├── supabase/              # Backend (Post-MVP)
│   ├── migrations/       # PostgreSQL schema
│   └── functions/        # Edge Functions (ocr-proxy, stripe-webhook, pair-device)
├── docs/                  # Design, implementation, database, testing, deployment, security plans
├── package.json
├── tsconfig.json
├── tailwind.config.js
└── README.md
```

## Commands (from AGENTS.md)

| Task | Command | Notes |
|------|---------|-------|
| **Install deps** | `npm ci` | Uses lockfile; run after clone |
| **Dev (desktop)** | `npm run tauri dev` | Hot reload React + Rust |
| **Build (desktop)** | `npm run tauri build` | Produces MSIX/DMG/AppImage |
| **Build (iOS)** | `npm run tauri ios build` | Requires macOS, Xcode, CocoaPods |
| **Build (Android)** | `npm run tauri android build` | Requires Android SDK, JDK 17 |
| **Test (Rust)** | `cd src-tauri && cargo test` | Unit + integration tests |
| **Test (TypeScript)** | `npm run test` | Vitest + React Testing Library |
| **Lint + Format** | `npm run lint && npm run format` | ESLint + Prettier |
| **Typecheck** | `npm run typecheck` | `tsc --noEmit` |
| **Run e2e** | `npm run test:e2e` | Playwright (desktop) |
| **Run mobile e2e** | `npm run test:mobile` | Appium |
| **Check Rust** | `cd src-tauri && cargo check` | Fast compile check |
| **Update deps** | `npm update && cd src-tauri && cargo update` | Review before committing |