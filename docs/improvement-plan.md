---
title: "SnapFind — Improvement Plan"
description: "Evidence-based analysis of SnapFind's current state and a prioritized plan to improve it"
status: active
last_updated: 2026-12-01
tags: [plan, quality, ci, security, release, roadmap]
---

# SnapFind — Improvement Plan

## How to read this

Every claim below was checked against the code in this session, on branch
`arena/d60a3ea6-snapfind` at commit `2441a2e`. Where a number appears, it came from a
command that was actually run; the command is named. Anything not verified is marked
**unverified** and is not presented as fact.

This file follows `AGENTS.md` rule C5: when this document and the code disagree, the code
is right — fix this document as part of the task.

**Scope note:** this plan is a _proposal_. Per `AGENTS.md`, database migrations, public
Tauri command signatures, the sync protocol, the capability file, OCR engine selection,
billing, and code signing are all **do not change without an explicit task**. Phases 0–2
are complete or safe to do now; Phases 3+ each need your explicit go-ahead.

---

## 1. Baseline: measured state

Measured on a Linux sandbox, Node 22. **Rust toolchain was not installed in this
environment**, so `cargo check`, `cargo test`, `cargo fmt --check` and the Rust half of CI
are **unverified** — see §5.

### What is strong

This is a better-engineered repository than most projects of its size, and the plan should
not pretend otherwise:

| Strength                                                 | Evidence                                                                                                                                                                                       |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Real test suite                                          | `npm test` → **53 files, 387 tests, all pass** (~43 s). 227 `#[test]`/`#[cfg(test)]` markers exist across the Rust sources.                                                                    |
| Written engineering rules that the code actually follows | `AGENTS.md` (34 KB) documents import resilience, main-thread/DB rules, event throttling, image-codec/`SUPPORTED_EXTENSIONS` drift protection, and an honest "Planned / Not Implemented" table. |
| Honest documentation culture                             | `docs/security-plan.md` and `AGENTS.md` explicitly refuse to claim unimplemented features (SQLCipher, sync, billing, telemetry). That is rare and worth preserving.                            |
| Substantial feature surface                              | OCR + FTS5 search, face search, visual groups, QR/P2P sharing, Jina semantic ranking, i18n (en/hi/ar), settings windows. ~26.5 k LOC TypeScript, ~16.9 k LOC Rust.                             |
| CI exists and is meaningful                              | `.github/workflows/ci.yml` runs audit, tests, lint, format, typecheck, build on the frontend, and fmt/check/test on Rust. The _gates_ were right; several were simply red.                     |

### What was broken (all fixed in this branch)

Before this branch, **CI could not have passed**, and the app could not be built. These
were not style opinions; each had a concrete failure mode:

| #   | Defect                                                                                                                                                                                                 | Failure mode                                                                                                                                                                                                                                                                                             | Severity                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 1   | `qr-scanner` is imported by `src/components/qr/QRScannerDialog.tsx` (line 44) and declared in `package.json`, but was **absent from `package-lock.json`**                                              | `npm ci` aborts → _every_ CI job dies at install; a fresh clone cannot build                                                                                                                                                                                                                             | **Blocker**                                 |
| 2   | `cross-spawn@7.0.6` (critical, `GHSA-ghv9-86vm-4v8m`) via `eslint`; CI runs `npm audit --audit-level=moderate`                                                                                         | Audit step exits 1 → CI red even after install fixed                                                                                                                                                                                                                                                     | **Blocker**                                 |
| 3   | `src/App.tsx` read `clearSelection` in a `useCallback` dependency array ~46 lines **before** its `const` declaration                                                                                   | TypeScript TS2448/TS2454 → `tsc` fails → `npm run build` fails. At runtime it is a temporal-dead-zone `ReferenceError` on every render of the library view                                                                                                                                               | **Blocker / crash**                         |
| 4   | `src/components/share/GalleryList.tsx` declared `interface Gallery` twice (one local, one exported)                                                                                                    | TS2395 → build fails                                                                                                                                                                                                                                                                                     | **Blocker**                                 |
| 5   | `eslint.config.js` did not ignore `sidecar/src/vendor/**` (57 vendored AlterSend files, Apache-2.0)                                                                                                    | `npm run lint` reported **21 errors, all in third-party code** → CI red                                                                                                                                                                                                                                  | High                                        |
| 6   | `.prettierignore` did not ignore vendored code; 62 of 71 unformatted files were vendored                                                                                                               | `npm run format:check` fails → CI red                                                                                                                                                                                                                                                                    | High                                        |
| 7   | `sidecar/dist/**` was not lint-ignored                                                                                                                                                                 | Lint **passed on a clean tree and failed after `npm run build:sidecar`** — a build-order trap that would surface as a mysterious CI/release failure                                                                                                                                                      | High                                        |
| 8   | `tauri.conf.json` requires `bundle.externalBin: ["binaries/snapfind-qr-sidecar"]`, but **no npm script built it**, and the output was **committed to git**                                             | Release bundle depends on a stale committed artifact; a clean clone produces no sidecar at all                                                                                                                                                                                                           | High                                        |
| 8b  | **`tauri-build` validates `externalBin` at compile time.** Untracking `src-tauri/binaries/` therefore broke `cargo check` with ``resource path `binaries/snapfind-qr-sidecar-<triple>` doesn't exist`` | The **entire Rust CI job was red**, and the error was invisible because job logs are served from an unreachable blob host (only surfaced once CI emitted `::error::` annotations). Fixed with a `--stub` mode that stages an inert placeholder; `cargo check`/`cargo test` now need no sidecar toolchain | **Blocker**                                 |
| 9   | `src/components/share/GalleryUpload.tsx` auto-upload effect listed `busy` as a dependency                                                                                                              | After a successful upload `busy` flipped `true→false`, re-firing the effect → **the same photos were uploaded again, indefinitely** (confirmed: 2 calls in the regression test when the fix is reverted)                                                                                                 | **High (real bug, silent data/cost issue)** |
| 10  | `altersend` is a recorded gitlink (`160000 commit fbebd73…`) — first with **no `.gitmodules`**, then with a `.gitmodules` pointing at a commit that **does not exist in the upstream repository** | `git submodule update --init` cannot succeed under any configuration; fresh clones get an empty directory plus a failing submodule command. **Resolved:** gitlink + `.gitmodules` removed, replaced by an in-repo provenance record with the actual Apache-2.0 `LICENSE`/`NOTICE` | Medium                                      |
| 9b  | **`screenshots` 0.8.10 cannot compile on Linux.** It resolves `dbus` 0.9.12, which fails against its own zbus `Proxy` API: `error[E0277]` in `dbus-0.9.12/src/blocking.rs`                             | `cargo check` failed for the **entire crate on Linux**, so **CI was red on `main` and on every branch — the repository had never had a green run.** Fixed by gating `screenshots` to Windows/macOS; smart capture returns a clear `InvalidInput` error elsewhere                                         | **Blocker**                                 |
| 9c  | `commands::qr::tests::offer_partitions_supported_images_only` used literal Windows paths (`C:\\p\\a.jpg`)                                                                                              | On Linux `Path::file_name()` does not split on `\\`, so the test failed — it had only ever passed on Windows. Now builds paths with `PathBuf::join`                                                                                                                                                      | High                                        |
| 11  | `docs/security-plan.md` and `AGENTS.md` both understated the capability file (claimed only `core`/`opener`/`dialog`; `shell:allow-execute` and `fs:*` are actually granted)                            | Documentation contradicts code, violating `AGENTS.md` C5; security review would miss a real permission surface                                                                                                                                                                                           | Medium                                      |

### Verified check matrix (after fixes)

Run from `SnapFind/`:

| Check         | Command                            | Before                                    | Now                                                                        |
| ------------- | ---------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------- |
| Clean install | `npm ci`                           | **FAIL** (`qr-scanner` missing from lock) | **PASS**                                                                   |
| Advisories    | `npm audit --audit-level=moderate` | **FAIL** (1 critical)                     | **PASS** (0)                                                               |
| Typecheck     | `npm run typecheck`                | **FAIL** (4 errors)                       | **PASS**                                                                   |
| Unit tests    | `npm test`                         | PASS (387)                                | **PASS** (389)                                                             |
| Lint          | `npm run lint`                     | **FAIL** (21 errors)                      | **PASS** (0 errors, 0 warnings)                                            |
| Format        | `npm run format:check`             | **FAIL** (71 files)                       | **PASS**                                                                   |
| Web build     | `npm run build`                    | **FAIL**                                  | **PASS**                                                                   |
| Sidecar build | `npm run build:sidecar`            | **did not exist**                         | **PASS**                                                                   |
| Rust checks   | `cargo check/fmt/test`             | **FAIL** (on `main` and every branch)     | **PASS on CI** — 190 tests; local run still unverified (no toolchain here) |

---

## 2. What changed in this branch

Behaviour changes, all with the failure they prevent:

- **`src/App.tsx`** — moved `clearSelection` above its first use; dropped a no-op
  dependency (`listExternalImages` is a module import, not state). Fixes the TDZ crash and
  the build.
- **`src/components/share/GalleryList.tsx`** — removed the duplicate `Gallery` interface.
- **`src/components/share/GalleryUpload.tsx`** — added a `uploadedSignature` ref so the
  auto-upload effect fires once per distinct path set instead of looping.
- **`src/components/share/GalleryUpload.test.tsx`** _(new)_ — 2 regression tests; the
  "exactly once" test **fails** if the fix is reverted (verified).
- **`sidecar/src/index.ts`** — `catch {}` in `runSelfTest` teardown now logs the reason via
  `writeLog` instead of silently discarding it.
- **`scripts/build-sidecar.mjs`** — removed an unused `readFileSync` import.
- **`scripts/install-sidecar.mjs`** _(new)_ — installs `sidecar/` deps, invoked by a new
  `postinstall` script; non-fatal by design so it can never break `npm ci` for the app.
- **`package.json`** — added `build:sidecar` and `postinstall`; `build:nsis`,
  `build:portable`, `build:release` now build the sidecar first.
- **`package-lock.json`** — added the missing `qr-scanner` tree; bumped `cross-spawn`.
- **`eslint.config.js` / `.prettierignore`** — ignore `sidecar/src/vendor/**`,
  `sidecar/dist/**`, `src-tauri/binaries/**`. Vendored Apache-2.0 code is not ours to
  restyle; reformatting it would make every future upstream diff unreadable.
- **`.gitignore` + `git rm --cached src-tauri/binaries`** — generated sidecar artifacts are
  no longer tracked (they stay on disk).
- **`.gitmodules`** — _removed._ Adding it made the `altersend` gitlink "resolvable"
  on paper only: the recorded commit (`fbebd73…`) is **not in the upstream history**, so
  `git submodule update --init` failed anyway. The gitlink is replaced by an in-repo
  provenance record (`sidecar/src/vendor/README.md`, `LICENSE`, `NOTICE`, colocated
  with the sources); `sidecar/src/vendor/` is the single source of truth for the build.
- **`AGENTS.md`, `docs/security-plan.md`** — corrected the capability list to match
  `capabilities/default.json`.

---

## 3. Prioritized plan

Ordered by _risk removed per unit of effort_. A phase is not started until the one before
it is green.

### Phase 0 — Restore a green build (DONE, this branch)

All items in §1 are fixed. **Exit criterion met:** the seven frontend checks pass from a
clean `npm ci`.

### Phase 1 — Make CI a real gate (1–2 days, safe to do now)

1. **Prove the Rust half.** `cargo check --locked`, `cargo fmt --all -- --check` and
   `cargo test --locked` were never observed here. Run the workflow on a PR and confirm
   both jobs are green. If Rust fails, that is the single highest-value fix next.
2. **Add the sidecar to CI.** Nothing tests `sidecar/` today. Add a job that runs
   `npm --prefix sidecar ci && npm run build:sidecar`. Without it, the release pipeline can
   break on sidecar changes and CI stays green.
3. **Add `scripts/install-sidecar.mjs` sanity to CI.** Confirm a cold
   `npm ci` really produces `sidecar/node_modules/typescript`.
4. **Stop depending on `npm audit` alone.** It only sees npm advisories. This branch proved
   the lockfile can silently drift from `package.json`; add a lockfile-freshness check
   (`npm ci` in CI already covers it — keep it, and never let anyone "fix" a red `npm ci`
   with `npm install`).

### Phase 2 — Close the release/packaging gaps (2–3 days, needs your OK for signing)

5. **Fix the sidecar packaging model.** The current design writes a **batch/sh launcher**
   named `snapfind-qr-sidecar-<triple>` that execs `node`. That means the "bundled binary"
   requires the **user to have Node 20+ installed**, which contradicts a desktop app's
   expectations. Options:
   - **(a) Ship Node via `node --experimental-sea-config` / a standalone binary** — heavy.
   - **(b) Bundle a Node runtime as a Tauri `resource`, and have the launcher exec it** —
     predictable, larger installer.
   - **(c) Reconsider the sidecar boundary** — port the needed P2P paths to Rust. Largest
     effort, best long-term result.
     Recommended: **(b)** now, evaluate **(c)** later. This is a design decision — **needs
     your explicit approval** before implementation.
6. **Smoke-test the bundle.** No test proves the bundled sidecar actually launches from the
   installed app. Add a post-build check that runs the staged launcher with `--self-test`
   (the sidecar already supports it) and asserts the `{"kind":"self-test","ok":true}` line.
7. **Auto-updater and code signing are absent** (`AGENTS.md` "Planned / Not Implemented").
   (Updated 2026-12-30: `tauri-plugin-updater` is registered and `plugins.updater` has an
   endpoint, but `pubkey` is empty so signed updates still don't work; signing certs remain
   owner-side.)
   Blocked on you: both need credentials and a release process, and `AGENTS.md` lists
   signing/release pipelines as _do not change without an explicit task_.

### Phase 3 — Security hardening (needs approval: capability file)

> **Status (updated 2026-12-30):** items 8–11 below are **done** — a strict `csp`/`devCsp` pair is
> set in `tauri.conf.json`, `shell:allow-execute` was removed from the capability file, the About
> window discloses the unencrypted DB, and logs rotate. The text below is kept as the rationale.

8. **CSP is `null`.** The app runs with no Content Security Policy. Recommended starting
   policy, which must be validated against the real bundle (the scanner, Supabase, Jina and
   the `data:` URLs used by thumbnails all matter):

   ```jsonc
   "csp": "default-src 'self'; img-src 'self' asset: data: blob: https://*.supabase.co; connect-src 'self' ipc: http://ipc.localhost https://*.supabase.co https://api.jina.ai; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
   ```

   `'unsafe-inline'` for styles is needed by the Tailwind/Radix setup; verify before
   removing. **Do not** add `'unsafe-eval'`. Add this deliberately, test every network
   feature, then keep it.

9. **Narrow `shell:allow-execute`.** It exists so the _Rust_ side can spawn the sidecar, but
   the permission is exposed to the **webview capability**. The webview never needs it. Move
   the spawn fully behind the Rust command (already the case — `qr/sidecar.rs` uses
   `std::process::Command`) and drop the permission, or scope it to the exact sidecar path
   only. _Requires review — capability file is on the do-not-change list._
10. **Review the `fs:*` grants.** `fs:default` plus explicit `allow-read-file` /
    `allow-write-file` / `allow-mkdir` is broader than app-data-only access. Confirm what
    the frontend genuinely needs (Android folder flows and `plugin-fs` usage) and scope the
    rest to app-data.
11. **The local database is plaintext SQLite.** `AGENTS.md` correctly refuses to call it
    encrypted. SQLCipher is a large change (**needs a task**); the cheaper win is to state
    the exposure plainly in the About window and README so users can make an informed
    choice.

### Phase 4 — Correctness and robustness (safe, incremental)

12. **Audit remaining `useEffect` dependency suppressions.** One suppression was added in
    this branch with a justification, but `react-hooks/exhaustive-deps` warnings are how
    defect #9 hid. Consider promoting it to `error` for `src/` and fixing the fallout
    deliberately rather than letting warnings accumulate.
13. **Test the failure paths, not just the happy paths.** 387 tests is a real asset, but the
    bugs found here were in effect lifecycles and teardown — exactly what is under-tested.
    Target the auto-upload, share-close, and OCR-queue retry paths.
14. **Surface `ImportReport.errors` / copy failures in UI.** The backend already counts and
    explains per-file failures; make sure they are reachable, since silent partial failure is
    the most damaging class of bug in a photo library.
15. **E2E is a stub.** `npm run test:e2e` exits 1 by design. A minimal Playwright smoke test
    (launch, import a fixture folder, search, open settings) would catch the TDZ-class bug
    that unit tests structurally cannot.
    **Done (2027-01-01):** `npm run test:e2e` runs 8 Playwright Chromium tests against the
    production web bundle: smoke, real-browser accessibility (keyboard/focus, inline
    validation, 320px), and a mocked-IPC shell flow (local-only entry, onboarding, empty
    library, search, settings) with an unlocked-shell axe scan. Native desktop-driver e2e
    and the Appium mobile flow remain missing.

### Phase 5 — Product and performance (after the foundation is solid)

16. **Bundle size.** `vite build` reports **891.79 kB** for the main chunk (244.59 kB gzip)
    and warns about chunking. Code-split the settings windows, the QR scanner
    (`qr-scanner` is dynamic already) and the face-search `onnxruntime-web` path.
    **Done (2027-01-01):** entry chunk reduced from 1,562.28 kB (428.90 kB gzip) to
    755.49 kB (205.38 kB gzip); ONNX Runtime, QR code generation, Supabase SDK, and
    non-English locale catalogs load on demand as separate chunks.
17. **Finish i18n.** Only `en`, `hi`, `ar` exist; the main window still renders English
    copy. `docs/i18n-plan.md` already specifies the target - the gap is catalog coverage,
    not architecture.
    **Done (2027-01-01):** 9 catalogs exist (`en`, `hi`, `ar`, `es`, `fr`, `de`, `ja`,
    `zh`, `he`) with main-window/settings/auth/share coverage, Devanagari font bundled,
    and non-English catalogs lazy-loaded so only `en` ships in the entry chunk.
    Native-speaker review is still pending.
18. **Local-first ranking.** `AGENTS.md` states local semantic/visual ranking is _not_
    implemented; only the opt-in Jina cloud path exists. Given the product's entire premise
    is "on your PC", a local embedding path is the most important _differentiating_
    engineering work on the list - and the largest.
    **Done:** local CLIP (migration 009) and local EmbeddingGemma meaning search
    (migration 010) run in the webview via lazy-loaded ONNX Runtime with Rust cosine/
    meaning search channels. Native GPU inference selection and 20k–50k latency
    benchmarks remain open.
19. **Repository hygiene.** Root-level `res-compiled.zip` (36 KB) and `docs/MASTER_PROMPT.md`
    (a self-described "degraded copy") are clutter. ~~The `altersend` submodule is now
    resolvable but is _only_ provenance for `sidecar/src/vendor/` — consider pinning the
    vendored copy as the single source of truth and dropping the gitlink entirely.~~
    **Done:** the gitlink and `.gitmodules` are gone. `sidecar/src/vendor/` is the single
    source of truth and holds the in-repo provenance record (`README.md`) plus the verbatim
    Apache-2.0 `LICENSE`/`NOTICE`, so a plain `git clone` needs no submodule step.

---

## 4. Suggested sequencing

| Phase | Content           | Gate to exit                                                    | Effort   |
| ----- | ----------------- | --------------------------------------------------------------- | -------- |
| 0     | Green build       | 7/7 frontend checks pass                                        | **Done** |
| 1     | CI as a real gate | Both CI jobs green on a PR; sidecar job added                   | 1–2 d    |
| 2     | Release/packaging | Sidecar launches from an installed bundle without a global Node | 2–3 d    |
| 3     | Security          | CSP set + tested; `shell:allow-execute` removed or scoped       | 2–3 d    |
| 4     | Correctness       | `exhaustive-deps` at error; E2E smoke test green                | 3–5 d    |
| 5     | Product/perf      | Chunking; i18n coverage; local embedding spike                  | ongoing  |

Rationale for the order: a project cannot improve faster than it can verify, and this one
was shipping a build that did not compile. Phase 0 buys the ability to _trust_ Phases 1–5;
Phase 3 is next-worst because a disabled CSP plus a webview-execute permission is the one
combination here with a real attacker story; product work (Phase 5) is deliberately last
because none of it matters if the release artifact cannot run.

---

## 5. What I could not verify

Stated plainly, per `AGENTS.md`:

- **Rust**: `cargo` and `rustc` are not installed in this sandbox. `cargo check --locked`,
  `cargo fmt --check`, and all 227 Rust test markers are **unverified**. I did not install a
  toolchain because that was not authorised and would not have reflected the CI image.
- **The Tauri app itself was never launched.** No desktop shell is available here. All
  verdicts are based on `tsc`, Vitest, ESLint, Prettier, `vite build`, and source reading.
- **The sidecar was compiled but not exercised** beyond the build (`--self-test` was not run
  against a real network).
- **`npm audit` reflects the advisory database on 2026-12-01**, not the day CI runs.
- **The chunk-size and `INEFFECTIVE_DYNAMIC_IMPORT` warnings** from `vite build` are warnings,
  not failures; they are reported as observations, not defects.

## 6. Decisions I need from you

1. **Phase 2 packaging**: bundle a Node runtime (option **b**), or move the sidecar to Rust
   (option **c**)? This is the biggest fork in the plan.
2. **Phase 3 CSP**: may I add the policy in §3.8 to `tauri.conf.json` and iterate against
   the real bundle? It touches a do-not-change-without-approval surface.
3. **Phase 3 capability narrowing**: may I remove or scope `shell:allow-execute` and narrow
   the `fs:*` grants?
4. **SQLCipher**: is local-database encryption in scope this year, or should we document
   plaintext SQLite as accepted risk and move on?
