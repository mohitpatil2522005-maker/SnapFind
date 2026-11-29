---
title: "Login & signup — detail plan"
status: proposed
last_updated: 2026-11-29
tags: [plan, auth, supabase, android]
---

# Login & signup — detail plan

## 1. Current state (verified in source)

- **Login only exists for sharing**, not for using SnapFind. The library, search,
  OCR and indexing work with no account. The "share" view (`SharePage.tsx`) is
  gated: `if (!session || !user) return <LoginScreen />;`.
- `src/components/share/LoginScreen.tsx` renders **only two OAuth buttons**:
  `Continue with Google` / `Continue with GitHub`, calling
  `sb.auth.signInWithOAuth({ provider })`.
  - **No email + password sign-in.**
  - **No first-party signup** (no `sb.auth.signUp`, no "create account", no
    email field, no confirmation flow).
  - **No error handling:** `login()` has `try/finally`, **no `catch`**; if
    `getSupabase()` rejects or OAuth fails, nothing is shown. `setBusy(false)`
    in `finally`. This is why "first login / signup" appears to do nothing.
  - **No `redirectTo`, no OAuth callback handling, no deep-link** return, so on
    Tauri/Android `signInWithOAuth` opens a browser and the session is never
    delivered back to the app.
- `src/components/share/useAuth.ts` reads `getSession()`, subscribes
  `onAuthStateChange`, exposes `signOut`. It assumes `getSupabase()` succeeds;
  it does not `catch`. `loading` is set `false` after `getSession`.
- `src/lib/supabase.ts`: `getSupabase()` caches a `SupabaseClient`.
- **Config:** Rust `commands::share::get_supabase_config` reads env
  `SUPABASE_URL` + `SUPABASE_ANON_KEY`; if either is missing it returns
  `InvalidInput("SUPABASE_URL environment variable is not set")`. No `.env`
  shipping, no Settings UI for it. On Android, env vars are effectively never
  set → `getSupabase()` rejects → silent failure.
- **`@supabase/supabase-js`** is already a dependency. No `tauri-plugin-deep-link`
  / `tauri-plugin-oauth` is registered.
- `SharePage` reads `profiles.trial_ends_at` for trial days and
  `docs/billing-plan.md` treats billing as deferred; **no payments** here.
- No login/auth strings anywhere in the rest of `src`.

**Root cause of "first login or signup not working":** there is no signup at
all; OAuth has no return-URL handling; and `get_supabase_config` fails when
`SUPABASE_URL`/`SUPABASE_ANON_KEY` aren't set, silently because `login()`
doesn't `catch`.

## 2. Decisions (proposed; needs sign-off per AGENTS C2)

1. **Keep library usage account-free.** Add login only for sharing/cloud
   features. (Confirms `plan.md`: sharing is separate; not local sync.)
2. **Add first-party email + password** in addition to OAuth, not instead of it.
3. **Auth provider = Supabase Auth** (already wired). No new auth vendor.
4. **Adding `tauri-plugin-deep-link`** (and using `tauri-plugin-opener`) is a
   **new dependency → ask first**.
5. **Secrets:** `SUPABASE_ANON_KEY` is a public client key but still must not be
   committed; provide it at runtime. Never log it. (AGENTS Security Notes.)
6. **Schema change:** creating `profiles` / `trial_ends_at` / `profiles.id`
   trigger touches Supabase migrations, **not** local SQLite. **Ask first.**
   `SharePage` already reads `profiles.trial_ends_at`; nothing creates the row.
7. Billing/trial enforcement stays deferred (`docs/billing-plan.md`); the
   `A 3-day trial starts on signup.` copy should not ship until enforced.

## 3. Implementation plan

### Phase 0 — Stop the silent failure (small, no schema change)

1. `LoginScreen.login`: add `catch`, surface `error` state, show a message.
2. `useAuth`: wrap `getSupabase()` + `getSession()` in `try/catch`; expose
   `error`; don't leave `loading=true`.
3. `getSupabase()`: on rejection, clear `cached` so a retry can succeed; don't
   cache a rejected promise.
4. **Config:** replace env-only `get_supabase_config` with (a) env fallback +
   (b) a Settings → sharing field persisted locally; **fail with a clear message
   "Supabase URL/anon key not configured."** No secret committed.
5. Remove/rework `A 3-day trial starts on signup.` unless trial is implemented.

### Phase 1 — First-party email signup + login

`LoginScreen` (and a `SharePage` "sign up" affordance):

- **Sign up:** email + password + confirm; `sb.auth.signUp({ email, password,
  options: { emailRedirectTo } })`. Show "check your email" for confirmation if
  `email_confirm` is on; handle `user_already_exists`.
- **Log in:** email + password; `sb.auth.signInWithPassword({ email, password })`.
- **Password reset:** `sb.auth.resetPasswordForEmail(email, { redirectTo })`.
- **Resend confirmation** optional.
- **Errors:** map `AuthError` to user messages; `catch`; `setBusy(false)`.
- **Password policy** + inline validation. No password logged.
- Keep OAuth buttons; fix them in Phase 2.

### Phase 2 — Fix OAuth on Tauri desktop + Android

- `redirectTo`: app deep link, e.g. `snapfind://auth/callback` (desktop) /
  Android `com.mohit.snapfind://auth/callback`.
- **Add `tauri-plugin-deep-link`** (ask first); register it; `onOpenUrl` /
  `app_links`; on `auth/callback`, `sb.auth.exchangeCodeForSession(url)`
  (or `setSession` for implicit). Register the scheme in `tauri.conf.json` +
  Android `AndroidManifest` intent-filter (`android:scheme`).
- Supabase dashboard: allow the redirect URL; enable Google/GitHub providers
  (external setup, not in repo).
- Supabase `detectSessionInUrl` semantics adjusted for Tauri (no `window`
  redirect). `signInWithOAuth({ skipBrowserRedirect: true })` + open browser
  via `@tauri-apps/plugin-opener`, then handle callback.
- Android: `Custom Tabs`/system browser; `appDataDir` session storage default
  `localStorage` may persist; verify.

### Phase 3 — Signup side effects (schema; ask first)

- Supabase migration: `profiles` table, `id uuid references auth.users`,
  `trial_ends_at timestamptz`, `created_at`; `on_auth_user_created` trigger to
  insert a `profiles` row with `trial_ends_at = now() + interval '3 days'`.
- **RLS** policies: user can read/update own profile; no cross-user access.
- Verify `SharePage` `profiles.select('trial_ends_at').eq('id', user.id)`
  works; `trialDays` computed; no crash when `data` is null.
- (Billing deferred; `expired` gating currently only hides sharing.)

### Phase 4 — Platform parity (Android/Desktop)

- Same `LoginScreen` on mobile; **not a second window**; reuse SharePage in
  place (related to Android settings fix).
- No `localStorage` reliance differences; test session restore on Android.

## 4. Acceptance criteria

- Signup (email/password) creates a Supabase user; confirmation email if
  enabled; sign-in works on **first attempt**; errors are visible (no silent
  failure).
- OAuth Google/GitHub returns to the app and sets `session`/`user` on Android +
  desktop.
- `SUPABASE_URL`/`SUPABASE_ANON_KEY` unset → **clear error**, not a dead button.
- No secrets in repo/logs. RLS prevents cross-user access.
- `useAuth` exposes `session/user/loading/error/signOut`.
- Library/search/OCR remain usable **without** login.

## 5. Verification

- Unit: `LoginScreen` renders email + password + signup + OAuth; `catch` path
  shows error; `useAuth` handles `getSupabase` rejection. (Vitest + RTL; mock
  `@/lib/supabase`.)
- `npm run typecheck`, `npm run test`, `cd src-tauri && cargo test`.
- Manual: signup → confirm → login on desktop; same on Android; OAuth return;
  logout; reset; `SUPABASE_URL` unset → clear error.
- `npm run lint`, `npm run format:check`, `cargo fmt --check`.

## 6. Out of scope / deferred

- Billing/Stripe (`docs/billing-plan.md`).
- Local SQLite encryption / device sync (`docs/sync.md`).
- Applying login to core library features.

## 7. Open questions (ask user)

1. Supabase project URL + **anon key**, and which OAuth providers are enabled?
2. Email confirmation required? Real SMTP? Redirect URLs allowed?
3. Provide Supabase credentials where? Settings UI vs env vs build-time? (never
   committed.)
4. Approve adding `tauri-plugin-deep-link`?
5. Approve Supabase `profiles` migration + RLS + `trial_ends_at` trigger?
6. Approve removing "3-day trial" copy until billing is real?
