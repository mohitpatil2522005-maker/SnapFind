---
title: "First-Run Sign-In, Model Setup, and Advanced Jina Settings"
description: "Detailed plan and implementation contract for the launch sign-in/sign-up gate, the first-run model download popup with a skip path, and moving Jina cloud ranking into Settings → Advanced."
status: implemented
last_updated: 2026-12-01
tags: [auth, onboarding, models, settings, jina, local-first]
---

# First-Run Sign-In, Model Setup, and Advanced Jina Settings

> **Scope of this task:** implement the launch sign-in/sign-up gate, show a
> one-time "download all models" popup after the gate unlocks (with a visible
> Skip path), make the same setup reachable from Settings, and move the Jina
> cloud-ranking panel (including its API key) out of the normal Search & AI
> flow into a new Settings → Advanced section.
>
> This document is the implementation contract. It narrows — and does not
> replace — `docs/auth-gate-plan.md` and `docs/login-signup-resolution-plan.md`.
> Where those documents describe a larger multi-phase product, this plan
> implements the smallest shippable slice that matches the request.

## 1. Goal

1. On launch the app asks for sign-in/sign-up before the library is usable.
2. A build with no Supabase config, or a user with no network, can still
   continue locally. The app must never be bricked by a missing cloud config.
3. After the gate unlocks, a popup offers to download every available
   on-device model in one action. It has a clear **Skip for now** button.
4. The same model setup is available from Settings at any time.
5. Jina cloud ranking stays available, but only under Settings → Advanced and
   only when the user supplies a Jina API key. The normal search setup no
   longer presents Jina as a required step.

## 2. Current state (verified in source)

| Area                    | What exists today                                                                                                         | Evidence                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Supabase config command | `get_auth_config` returns `{ configured, url, anonKey }`; env override → baked value → unconfigured                       | `SnapFind/src-tauri/src/commands/auth.rs`, registered in `lib.rs`                                |
| Supabase client         | `getSupabase()` caches a client; throws `AuthNotConfiguredError` when unconfigured                                        | `SnapFind/src/lib/supabase.ts`                                                                   |
| Sign-in UI              | OAuth-only `LoginScreen`, mounted only inside Share                                                                       | `SnapFind/src/components/share/LoginScreen.tsx`, `SharePage.tsx`                                 |
| Session hook            | Share-scoped `useAuth` with no error state, no gate                                                                       | `SnapFind/src/components/share/useAuth.ts`                                                       |
| App shell               | Renders the library immediately; no gate                                                                                  | `SnapFind/src/App.tsx`, `main.tsx`                                                               |
| Settings sections       | `hub, general, folders, visual, meaning, faces, ai, indexing, language, about`                                            | `SnapFind/src/tauri/settings-windows.ts`                                                         |
| Jina panel              | Full API-key + channels + index UI under `ai`                                                                             | `SnapFind/src/components/settings/JinaRankingSettings.tsx`, `AiRankingWindow.tsx`                |
| Local model downloads   | CLIP (downloadable), EmbeddingGemma (registry present, download intentionally unavailable), face models (Rust downloader) | `SnapFind/src/state/model-downloads.ts`, `src-tauri/src/commands/models.rs`, `commands/faces.rs` |
| First-run onboarding    | Designed only; no component, no keys seeded                                                                               | `docs/onboarding-plan.md`                                                                        |
| Auth gate               | Designed only                                                                                                             | `docs/auth-gate-plan.md`                                                                         |

## 3. Decisions

### D1 — The gate is a full-window state in both webviews

`main` and the one `settings` window render the same `AuthGate`. The gate wraps
the routed app in `main.tsx`, so a settings window cannot be used to bypass the
sign-in requirement.

### D2 — Jina moves to Settings → Advanced

- The `ai` section is removed from the normal hub groups.
- A new `advanced` section owns the existing `JinaRankingSettings` panel and a
  model-setup entry.
- `#/settings/ai` remains a **legacy alias** for `#/settings/advanced` so old
  links and old settings-window labels keep working.
- The Jina panel keeps its API key, channels, reranker and index controls; it
  is labelled as optional cloud ranking, not as a required search setup.

### D3 — A build with no cloud config can continue locally

When `get_auth_config` reports `configured: false`, the gate shows an explicit
"Cloud sign-in is not configured in this build" panel plus **Use SnapFind
without an account**. The choice is persisted as `auth_local_only = 'true'` in
the existing key/value settings table, so the app is usable on the next launch
too.

The same local-only path is offered when the user is signed out (for example,
no network) so the local-first product still works. This is the user-approved
exception to a strict gate.

### D4 — No local SQLite schema change

The only new persisted values are settings-table rows:

| Key                | Values               | Meaning                                                |
| ------------------ | -------------------- | ------------------------------------------------------ |
| `auth_local_only`  | `'true'` / `'false'` | The user chose to use the app without an account       |
| `model_setup_done` | `'true'` / `'false'` | The first-run model popup has been shown and dismissed |

The settings table is already key/value; no migration is required.

### D5 — Model setup is one dialog with two entry points

`ModelSetupDialog` is rendered in the library window (first run) and in
Settings → Advanced (any time). It downloads the available models sequentially:

1. CLIP ViT-B/16 (visual search, 391 MB, verified source).
2. InsightFace buffalo_l (face detector + recognizer, ~191 MB, downloaded by
   Rust).
3. EmbeddingGemma (330 MB) is listed honestly as **not available in this
   build** because the backend registry deliberately has no verified source
   URL. It is not faked.

**Download all** starts the available downloads. **Skip for now** closes the
dialog and persists `model_setup_done = 'true'`. Closing the dialog does the
same so the popup cannot nag on every launch.

### D6 — No new dependencies and no public command changes

The implementation reuses `@supabase/supabase-js`, the existing dialog/button
primitives, `get_settings` / `set_setting`, `get_model_status` /
`save_model_chunk` / `cancel_model_download`, and the face model commands. No
Rust command signature changes and no new npm/Rust dependency.

### D7 — All new copy goes through the typed catalogs

Every new string is added to `en`, `hi` and `ar`. A missing key is a TypeScript
compile error, and the catalog-parity test catches drift.

## 4. Architecture

```
SnapFind/src/
  components/
    auth/
      AuthProvider.tsx            NEW  boots/cleans the auth store
      AuthGate.tsx                NEW  boot / gate / children decision
      AuthScreen.tsx              NEW  email+password sign-in, sign-up, verify,
                                       config-missing and local-only paths
    setup/
      ModelSetupDialog.tsx        NEW  Download all / Skip / per-model status
      use-first-run-setup.ts      NEW  one-time popup decision
    settings/
      windows/
        AdvancedWindow.tsx        NEW  Jina panel + model setup entry
        AccountWindow.tsx         NEW  account / local-only / sign out
        AiRankingWindow.tsx       REMOVED (replaced by AdvancedWindow)
      SettingsWindowHost.tsx      MODIFIED  new routes
      windows/HubWindow.tsx       MODIFIED  new groups and rows
  tauri/settings-windows.ts       MODIFIED  advanced/account + ai alias
  main.tsx                        MODIFIED  AuthProvider + AuthGate around both roots
  App.tsx                         MODIFIED  first-run model dialog
  lib/i18n/locales/{en,hi,ar}.ts  MODIFIED  new auth/advanced/setup keys
```

### 4.1 Auth state machine

```
boot
 ├─ get_auth_config → configured:false → signed_out + configMissing
 │                                        └─ "Use without account" → local_only
 ├─ get_settings.auth_local_only = true → local_only (session, if any, wins)
 ├─ getSupabase().auth.getSession()
 │    ├─ session → unlocked
 │    └─ none    → signed_out
 └─ onAuthStateChange
      ├─ SIGNED_IN / TOKEN_REFRESHED → unlocked
      └─ SIGNED_OUT                 → signed_out
```

Additional states:

| State          | Meaning                              | Gate renders                   |
| -------------- | ------------------------------------ | ------------------------------ |
| `booting`      | Config/session resolution in flight  | Boot panel                     |
| `signed_out`   | No session                           | `AuthScreen` (sign-in/sign-up) |
| `verify_email` | Sign-up succeeded but no session yet | Verify panel                   |
| `unlocked`     | Valid Supabase session               | Children                       |
| `local_only`   | User chose the local path            | Children                       |

Error codes are stable and mapped to i18n keys:

`invalid_credentials`, `email_not_confirmed`, `email_taken`, `rate_limited`,
`weak_password`, `network`, `email_invalid`, `generic`.

### 4.2 Session lifecycle details

- `signInWithPassword({ email, password })` unlocks on a session.
- `signUp({ email, password })` unlocks when Supabase returns a session
  (confirmation disabled); otherwise it switches to `verify_email`.
- `resend({ type: 'signup', email })` re-sends the confirmation mail with a
  client-side cooldown.
- **Check again** calls `refreshSession()` and then `getUser()`; if the address
  is now confirmed the app unlocks, otherwise the screen stays with a neutral
  notice.
- `signOut()` clears the Supabase session and `auth_local_only`, then re-gates.
- `exitLocalOnly()` clears `auth_local_only` and shows the auth screen again.

### 4.3 Model setup flow

```
gate unlocks
  → App reads model_setup_done
      → not 'true' → ModelSetupDialog(open)
          ├─ Download all → CLIP (fetch → save_model_chunk)
          │                 → face models (download_face_models)
          │                 → EmbeddingGemma shown as unavailable
          ├─ Skip for now → setSetting('model_setup_done','true') + close
          └─ Close        → same as Skip
Settings → Advanced → "Open model setup" → same dialog
```

The dialog shows the real on-disk state from `get_model_status` and
`face_models_status`; it never invents progress or a completed state.

## 5. Settings contract changes

| Route                 | Title            | Contents                                                         |
| --------------------- | ---------------- | ---------------------------------------------------------------- |
| `#/settings/advanced` | Advanced         | Optional Jina cloud ranking panel; "Set up on-device models" row |
| `#/settings/account`  | Account          | Signed-in email, local-only status, sign out / sign in           |
| `#/settings/ai`       | Advanced (alias) | Redirects to the Advanced section                                |

Hub groups after the change:

- **Search & AI:** Visual search, Search by meaning, Face search.
- **Library:** Folders, Indexing.
- **App:** General, Language & region, Account, About.
- **Advanced options:** Advanced (optional cloud ranking + model setup), with an
  "Optional" badge. Account joins the App group.

## 6. Files to change

### New

- `SnapFind/src/components/auth/AuthProvider.tsx`
- `SnapFind/src/components/auth/AuthGate.tsx`
- `SnapFind/src/components/auth/AuthScreen.tsx`
- `SnapFind/src/components/setup/ModelSetupDialog.tsx`
- `SnapFind/src/components/setup/use-first-run-setup.ts`
- `SnapFind/src/components/settings/windows/AdvancedWindow.tsx`
- `SnapFind/src/components/settings/windows/AccountWindow.tsx`
- `SnapFind/src/components/auth/AuthGate.test.tsx`
- `SnapFind/src/components/setup/ModelSetupDialog.test.tsx`
- `SnapFind/src/components/setup/use-first-run-setup.test.tsx`

### Modified

- `SnapFind/src/main.tsx`
- `SnapFind/src/App.tsx`
- `SnapFind/src/tauri/settings-windows.ts`
- `SnapFind/src/components/settings/SettingsWindowHost.tsx`
- `SnapFind/src/components/settings/windows/HubWindow.tsx`
- `SnapFind/src/components/ui/icons.tsx`
- `SnapFind/src/lib/i18n/locales/en.ts`
- `SnapFind/src/lib/i18n/locales/hi.ts`
- `SnapFind/src/lib/i18n/locales/ar.ts`
- `SnapFind/src/components/settings/windows/HubWindow.test.tsx`
- `SnapFind/src/tauri/settings-windows.test.ts`

### Removed

- `SnapFind/src/components/settings/windows/AiRankingWindow.tsx` (replaced by
  `AdvancedWindow.tsx`; `#/settings/ai` remains an alias)

## 7. Test matrix

| Test                                      | File                           | What it proves                                      |
| ----------------------------------------- | ------------------------------ | --------------------------------------------------- |
| Gate shows sign-in when signed out        | `AuthGate.test.tsx`            | The library is not reachable without a session      |
| Existing session unlocks                  | same                           | A stored Supabase session reaches `unlocked`        |
| Successful sign-in unlocks                | same                           | `signInWithPassword` result reaches `unlocked`      |
| Invalid credentials show a stable message | same                           | Errors are codes, not raw provider strings          |
| Config missing offers local-only          | same                           | Unconfigured builds are usable                      |
| Persisted local-only unlocks              | same                           | `auth_local_only = 'true'` survives a relaunch      |
| Sign-up without a session shows verify    | same                           | Email-confirmation path                             |
| Dialog lists all three models             | `ModelSetupDialog.test.tsx`    | CLIP, face, EmbeddingGemma are visible and honest   |
| No download before the user asks          | same                           | The popup does not start network traffic by itself  |
| Download all starts available downloads   | same                           | CLIP fetch + `download_face_models` invoked         |
| Skip reports dismissal                    | same                           | The dialog calls `onDismiss`                        |
| First-run hook persists the decision      | `use-first-run-setup.test.tsx` | Opens once, then writes `model_setup_done = 'true'` |
| Hub routes every row                      | `HubWindow.test.tsx`           | Advanced/Account rows route correctly               |
| Route alias `ai` → `advanced`             | `settings-windows.test.ts`     | Old links keep working                              |
| Catalog parity                            | `i18n.test.tsx`                | New keys exist in en/hi/ar                          |

## 8. Verification commands

```bash
cd SnapFind
npm run typecheck
npm run test
npm run lint
npm run build
```

No Rust files change, so `cargo check` / `cargo test` are not required for this
slice; the existing `get_auth_config` tests already cover the backend contract.

## 9. Risks and follow-ups

- **No Supabase project in this checkout.** The gate is exercised with mocks;
  a real sign-up/login round trip needs `SNAPFIND_SUPABASE_URL` and
  `SNAPFIND_SUPABASE_ANON_KEY` (or baked release values) plus the project's
  "Confirm email" setting. Until then, local-only is the working path.
- **The settings window restores its own session.** Tauri webviews share the
  app's localStorage in practice; if a platform does not, the settings window
  shows the gate and the user can choose local-only. This is a known limitation
  of the localStorage session storage documented in `docs/auth-gate-plan.md`
  D7.
- **EmbeddingGemma remains unavailable** until a verified repository URL is
  added to `commands/models.rs`. The dialog says so instead of pretending.
- **Jina is still the only implemented semantic/visual engine.** Moving it to
  Advanced hides it from the default flow; it does not add local inference.
- **Share page auth is unchanged** in this slice. The global gate means the
  user is normally already signed in; the share page's own OAuth-only
  `LoginScreen` remains for the local-only case and can be unified later.
