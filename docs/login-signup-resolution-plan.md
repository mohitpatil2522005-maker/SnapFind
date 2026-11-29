---
title: "Login & Signup Failure Resolution Plan"
description: "Detailed root-cause analysis and phased plan to fix login and signup failures."
status: plan
last_updated: 2026-11-29
tags: [auth, supabase, login, signup, plan]
---

# Login & Signup Failure Resolution Plan

> **Status:** plan only. Nothing here is implemented by this document. The app
> currently has **no email/password login or signup at all** (see §1). The
> repository already contains a broader launch-gate design in
> [`docs/auth-gate-plan.md`](./auth-gate-plan.md); this plan is a focused,
> actionable subset targeting **login and signup failures** and cross-references
> it. Per `AGENTS.md`, no public Tauri command is changed, no DB schema is
> changed, and no new dependency is added without explicit approval.

---

## 1. What exists today (evidence-based)

Verified against source in this repository:

| Area | Current state | Source |
| --- | --- | --- |
| Auth provider | **Supabase** (`@supabase/supabase-js`); `getSupabase()` caches a client in a module-level promise; recreated on error | `SnapFind/src/lib/supabase.ts` |
| Login UI | **OAuth only.** `LoginScreen` renders "Continue with Google" / "Continue with GitHub"; **no email field, no password field, no sign-up form** | `SnapFind/src/components/share/LoginScreen.tsx` |
| `signInWithOAuth` | `sb.auth.signInWithOAuth({ provider })`; **no `redirectTo`, no `skipBrowserRedirect`, no PKCE wiring**; no `detectSessionInUrl` handler | `LoginScreen.tsx`, `src/lib/supabase.ts` |
| Login scope | Login lives **only inside the Share feature**; `SharePage` shows `LoginScreen` when `!session || !user`; nothing else in the app requires or surfaces auth | `src/components/share/SharePage.tsx` |
| Session hook | `useAuth` exposes `{ session, user, loading, signOut }`; subscribes `onAuthStateChange`; **no `error`, no `loading`-vs-error distinction, no refresh-failure handling** | `src/components/share/useAuth.ts` |
| Config source | Rust `get_supabase_config` reads **`SUPABASE_URL` / `SUPABASE_ANON_KEY` from `std::env::var` only**; returns `AppError::Internal` when unset; **no build-time baked value, no shipped default** | `src-tauri/src/commands/share.rs`, `src/lib/supabase.ts` |
| `share.rs` `load_config` | Same env-only read; `getSupabaseConfig()` wrapper rethrows | `src-tauri/src/commands/share.rs` |
| Account table | Supabase `public.profiles` + `handle_new_user()` trigger creates a profile, `trial_ends_at = now() + 3 days` | `supabase/migrations/0001_init.sql` |
| Email confirmation | Not referenced in app code; depends entirely on **Supabase project "Confirm email" setting**; no `emailConfirmed` check in the client | repo-wide search |
| Sign-out | `useAuth.signOut()`; no account UI outside share | `src/components/share/useAuth.ts` |
| CSP | `tauri.conf.json` `"csp": null` | `src-tauri/tauri.conf.json` |
| Session storage | `supabase-js` default `localStorage` (webview) | `src/lib/supabase.ts` |
| Android | No Android auth wiring; OAuth in a Tauri webview needs a deep-link callback that **is not configured** | repo-wide search |

**Conclusion:** there is currently **no email/password signup path at all**, and
**login fails silently whenever Supabase config is missing** or **OAuth cannot
complete** in the desktop/Android webview. "Signup fails" and "login fails"
mostly reduce to **(a) no such UI**, **(b) config missing**, **(c) OAuth
redirect/deep-link not wired**, **(d) no error surfacing**, **(e) email
verification mismatch**, and **(f) RLS/profile-trigger issues**.

---

## 2. Root-cause catalogue

### 2.1 Signup failures

| # | Cause | Mechanism | Evidence |
| --- | --- | --- | --- |
| S1 | **No signup UI exists** | `LoginScreen` has no email/password sign-up; the only way to create an account is Supabase OAuth, which itself needs config + deep-link | `LoginScreen.tsx` |
| S2 | **No email/password path** | No `supabase.auth.signUp({ email, password })` call anywhere | repo-wide search |
| S3 | **Email confirmation mismatch** | If Supabase project has "Confirm email" on, `signUp` returns no session; app neither shows a verify screen nor checks `emailConfirmedAt`; user appears "not logged in" | `supabase-js` semantics; no client handling |
| S4 | **Signup trigger / RLS failure** | `handle_new_user()` inserting `public.profiles` can fail (RLS, `search_path`, missing table in the target Supabase project); client sees generic failure | `supabase/migrations/0001_init.sql`, `0002_rls.sql` |
| S5 | **Weak/absent password policy + no validation** | No client-side strength check; provider rejects; raw provider message not surfaced | `LoginScreen.tsx` |
| S6 | **Existing-email signup** | Re-signup with an existing email returns a Supabase error; not distinguished from other failures; risk of account-enumeration messaging | `supabase-js` |
| S7 | **Rate limiting** | Supabase auth rate limits; no client cooldown; user retries blindly | `supabase-js` |
| S8 | **Config missing** | No `SUPABASE_URL`/`SUPABASE_ANON_KEY`; `get_supabase_config` throws; signup can't even start | `share.rs`, `supabase.ts` |

### 2.2 Login failures

| # | Cause | Mechanism | Evidence |
| --- | --- | --- | --- |
| L1 | **Config missing / not baked** | `get_supabase_config` errors when env unset; **installed users have no env**; `getSupabase()` rejects; UI can't configure | `share.rs`, `supabase.ts` |
| L2 | **OAuth redirect not wired** | `signInWithOAuth` with no `redirectTo`; in a Tauri webview there is no HTTPS origin; **no `snapfind://` deep-link**, no `detectSessionInUrl`, no PKCE `flowType`, no OS protocol registration; the post-OAuth redirect lands nowhere | `LoginScreen.tsx`, `supabase.ts`, `tauri.conf.json`, `capabilities` |
| L3 | **No session restore error handling** | `getSession()` + `onAuthStateChange`; a **failed token refresh is indistinguishable from signed-out**; no `offline` vs `revoked` distinction | `useAuth.ts` |
| L4 | **Revoked / expired session not re-gated** | No `SIGNED_OUT`/revoked handling to clear UI; no re-check on window focus | `useAuth.ts` |
| L5 | **No error state** | `useAuth` has no `error`; failures are swallowed; user sees nothing | `useAuth.ts` |
| L6 | **No email/password login** | Only OAuth; if OAuth provider or network is blocked, **no fallback** | `LoginScreen.tsx` |
| L7 | **CSP `null` + network** | Not a current failure, but no `connect-src` for Supabase; hardening gap that would break auth once CSP is set | `tauri.conf.json` |
| L8 | **localStorage token in webview** | `supabase-js` default; session lost if webview storage cleared; weak on shared machine; not a crash but a login-state failure | `supabase.ts` |
| L9 | **Rate limiting** | Repeated attempts; no cooldown; opaque failure | `supabase-js` |
| L10 | **Android-specific** | OAuth needs deep-link + intent filters; storage/login on Android untested | `gen/android`, `tauri.conf.json` |

---

## 3. Resolution plan (phased)

**Principles:** stable `AppError` codes, never render raw provider strings; no
new Tauri command signatures (additive `get_auth_config` only); no local SQLite
schema change; local-first preserved; offline cached session unlocks.

### Phase 0 — Confirm & configure (blocking prerequisites)

1. **Pick the production Supabase project**; capture `SUPABASE_URL` +
   `SUPABASE_ANON_KEY`. (The anon key is public-by-design; **RLS is the
   control**; never commit it.)
2. **Enable "Confirm email"** in Supabase → Authentication → Providers → Email
   (product decision; see `docs/auth-gate-plan.md` Q2). Decide verification
   policy explicitly. **Recommended:** require confirmed email before unlock.
3. **Enable email/password provider**; set password min length; configure SMTP
   for confirmation/reset emails; set auth **rate limits**.
4. **Apply Supabase migrations** `0001`–`0004` + the auth-gate migration; verify
   `handle_new_user()` creates a `profiles` row and RLS blocks cross-user reads.
5. **Configure redirect allowlist** for the Phase-2 callback URL(s).

**DoD:** a test user can sign up + confirm + log in against the scratch project;
migrations apply cleanly; RLS checks pass.

### Phase 1 — Reliable config plumbing (fixes S8, L1)  *[maps to `auth-gate-plan.md` Phase 1]*

- **Add additive `get_auth_config`** Tauri command (existing `get_supabase_config`
  left untouched). Resolution order:
  1. `SNAPFIND_SUPABASE_URL` / `SNAPFIND_SUPABASE_ANON_KEY` env (dev override);
  2. **build-time baked** `option_env!` (release builds; never hardcoded in repo);
  3. else `configured: false` (typed `config_missing`, **no network attempted**).
- Frontend `src/lib/supabase.ts` reads config via `getAuthConfig()`; surfaces a
  **"This build is not configured for cloud sign-in"** state instead of throwing.
- Keep `getSupabase()` cache + reset-on-error.
- `supabase-js` `auth` options: `persistSession`, `autoRefreshToken`,
  `detectSessionInUrl`, `flowType: 'pkce'`.

**DoD:** release build has configured auth; unconfigured build shows explicit
screen; no raw provider strings; Rust unit tests for resolution order.

### Phase 2 — Email + password signup & login (fixes S1, S2, S3, S5, S6, L6)  *[`auth-gate-plan.md` Phase 2 / D4]*

- Add `AuthScreen` with **Sign in / Sign up** toggle; email + password;
  client validation (email format, password min length); labelled fields;
  `role="alert"` errors; `aria-busy`; Enter submits.
- `supabase.auth.signUp({ email, password, options: { emailRedirectTo } })`.
- **Email-verification handling:** if project requires confirmation, show
  `unverified` "check your email" + **resend** + **cooldown**; on confirm,
  pick up session via `onAuthStateChange` + `refreshSession()` on window focus +
  a "Check again" button. Check `user.emailConfirmedAt`.
- **Login:** `supabase.auth.signInWithPassword({ email, password })`; map errors
  to stable codes: `invalid_credentials` (identical for wrong-password /
  no-such-user; **no enumeration**), `email_not_confirmed`, `rate_limited`,
  `network`, `generic`.
- **Password reset:** `resetPasswordForEmail`; neutral confirmation (no
  enumeration); recovery callback.
- **OAuth kept** (Google/GitHub) as an *additional* path, not the only one.

**DoD:** signup creates confirmed account; login works; verification + resend +
reset work; errors are codes; no enumeration; i18n keys in `en`/`hi`/`ar`.

### Phase 3 — Signup trigger + RLS hardening (fixes S4)  *[`auth-gate-plan.md` Phase 4]*

- Ensure `handle_new_user()` is `security definer`, `set search_path = public`,
  idempotent, `on conflict do nothing`; creates profile; doesn't fail signup.
- Verify RLS on `profiles` (owner-only select/update) + gallery policies; add
  `status`/`email_verified_at` via a **new** `supabase/migrations/0005_*.sql`
  (do **not** edit applied migrations).
- Surface signup-time profile-creation failure as a retryable error.

**DoD:** signup → profile row; RLS negative tests; migration applies on scratch.

### Phase 4 — Robust session lifecycle (fixes L3, L4, L5, L8, L9, L2-on-Android)  *[`auth-gate-plan.md` Phases 2/5/6]*

- `useAuth` → shared auth store: `status` (`booting|signed_out|unverified|
  unlocked|offline|suspended|error`) + `error` (stable code) + `user`.
- **Refresh failure handling:** distinguish **network** (keep session, `offline`)
  from **revoked/expired** (`SIGNED_OUT`, re-gate); refresh once on clock skew;
  revalidate on window focus / `visibilitychange`.
- **Rate-limit handling:** map `429`, disable submit during cooldown, live
  countdown; rely on Supabase server limits.
- **OAuth deep-link (Android + desktop):** `tauri-plugin-deep-link`
  (**ask first** — new dependency), `snapfind://auth/callback`, OS protocol
  registration, Android intent-filter, Supabase redirect allowlist, PKCE pickup.
- **Android:** verify email/password login on device; verify session persistence;
  verify no webview-localStorage loss; confirm storage permissions unaffected.
- **Token storage:** v1 `localStorage` documented; Phase-6 move refresh token to
  **OS keychain** (**ask first** — new Rust dependency); custom `storage` adapter.
- **Sign-out:** clear session + cached state; available outside share.

**DoD:** offline-with-cached-session unlocks; revoked re-gates; Android login +
session persistence verified on an emulator/device; no token in logs.

### Phase 5 — UX + hardening (fixes L7 + polish)

- **CSP:** `default-src 'self'; connect-src 'self' https://*.supabase.co
  wss://*.supabase.co; img-src 'self' data: blob: https://*.supabase.co;
  style-src 'self' 'unsafe-inline'`. **Reviewed separately** (config change).
- Consistent auth copy; offline banner; sign-out; account UI; i18n.
- No provider message rendered raw; raw logged at `debug` without tokens.

---

## 4. Signup-failure checklist (concrete debugging)

When signup fails today, check in order:

1. **Is there even a signup UI?** (No — Phase 2 adds it.) Currently signup =
   OAuth only.
2. **Config:** `get_supabase_config` not throwing? `SUPABASE_URL` /
   `SUPABASE_ANON_KEY` set (env or baked)? (L1/S8)
3. **Provider:** email/password provider enabled; password policy met. (S5)
4. **Confirm email:** project setting vs client `emailConfirmedAt`. (S3)
5. **Trigger/RLS:** `handle_new_user` ran; `public.profiles` row exists; no RLS
   error. (S4)
6. **Existing email:** not re-registering. (S6)
7. **Rate limit:** not `429`. (S7)
8. **OAuth (if used):** redirect allowlist + deep-link + PKCE. (L2)
9. **Error surfaced:** no swallowed promise; stable code. (L5)

## 5. Login-failure checklist

1. **Config present?** (L1) 2. **OAuth redirect/deep-link/PKCE?** (L2)
3. **Session restore:** `getSession` + `onAuthStateChange`; refresh-token
   validity; `offline` vs `signed_out`. (L3/L4) 4. **Email confirmed?**
   5. **Rate limited?** (L9) 6. **Android wiring?** (L10)
7. **CSP allowing Supabase?** (L7, future) 8. **Session storage intact?** (L8)

---

## 6. Verification (when implemented)

- `cd SnapFind && npm run typecheck && npm run lint && npm run test && npm run build`
- `cd SnapFind/src-tauri && cargo test && cargo fmt --check && cargo check`
- Supabase scratch project: migration apply; signup→confirm→login; RLS negative;
  `handle_new_user` creates profile; reset-password; rate-limit.
- **Android emulator/device:** email+password login; session persistence across
  restart; offline-with-cached-session; (Phase 4) OAuth deep-link round trip.
- **Desktop (Win/macOS/Linux):** same matrix; OAuth deep-link (Phase 4).
- Manual acceptance reused from `docs/auth-gate-plan.md` §12.4 + signup cases.

---

## 7. Boundaries / non-goals

- **No local SQLite schema change**; auth state in Supabase session + `profiles`.
- **No change to existing public Tauri commands**; `get_auth_config` is additive.
- **Entitlements/billing deferred** (`docs/billing-plan.md`); gate asks only
  "valid session?".
- **Mobile production flows deferred** per `AGENTS.md`; Android items are
  recommendations pending on-device verification.
- New dependencies (`tauri-plugin-deep-link`, keychain crate) **require explicit
  approval**.

## 8. Related

- `docs/auth-gate-plan.md` — full launch-gate design (this is a focused subset).
- `docs/security-plan.md`, `docs/billing-plan.md`, `docs/plan.md`,
  `docs/settings-contract.md`, `AGENTS.md`.
- `supabase/migrations/0001_init.sql`, `0002_rls.sql`, `0003_storage.sql`,
  `0004_*.sql`.
