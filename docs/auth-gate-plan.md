---
title: "Launch Authentication Gate — Sign Up / Log In Before the App Opens"
description: "Full plan for making account authentication a hard prerequisite at application start: gate architecture, session lifecycle, per-surface behaviour, Supabase and Rust changes, error catalogue, test matrix, and phased rollout."
status: planned
last_updated: 2026-11-28
tags: [auth, supabase, onboarding, gating, ux, plan]
---

> **Status: PLANNED — nothing in this document is implemented.** This is a design
> record produced against the source as of 2026-11-28. `docs/billing-plan.md`
> boundary-guards auth/payment code: _"No billing/auth/payment code may be
> changed without an explicit task."_ The explicit task that produced this
> document is _"chalu hote hi signup/login karna chahiye tabhi app on hoga — sare
> detail plan banao."_ Implementation still requires an explicit go-ahead, and the
> deployment prerequisites in §14 must be supplied before Phase 1 can run.

## Table of contents

- [1. Goal](#1-goal)
- [2. What this plan does not do](#2-what-this-plan-does-not-do)
- [3. Current state audit](#3-current-state-audit)
- [4. Decisions](#4-decisions)
- [5. The gate state machine](#5-the-gate-state-machine)
- [6. Architecture](#6-architecture)
- [7. Surface-by-surface behaviour](#7-surface-by-surface-behaviour)
- [8. Error and edge-case catalogue](#8-error-and-edge-case-catalogue)
- [9. Internationalisation](#9-internationalisation)
- [10. Accessibility](#10-accessibility)
- [11. Security review](#11-security-review)
- [12. Test matrix](#12-test-matrix)
- [13. Rollout phases](#13-rollout-phases)
- [14. Open decisions and deployment prerequisites](#14-open-decisions-and-deployment-prerequisites)
- [15. Risks](#15-risks)
- [16. Related documents](#16-related-documents)

---

## 1. Goal

SnapFind must not be usable until the person sitting at the keyboard has proven
they own an account.

Concretely, from the moment the process starts:

1. The main window shows an authentication screen — **not** the library, **not**
   the search bar, **not** the header toolbar.
2. The user signs up with email + password, or logs in with an existing
   account.
3. Only when a valid session exists does the application shell render and the
   app "turn on".
4. The gate is re-evaluated on every launch. Signing out returns the app to the
   locked state immediately.

Everything else in this document exists to make that rule hold without breaking
the local-first property the rest of the product is built on.

---

## 2. What this plan does not do

These are excluded on purpose, and each exclusion maps to an existing boundary
in the repository.

| Excluded                                                 | Why                                                                                                         | Reference                                                |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Entitlements, tiers, Stripe, pricing                     | Billing is deferred and boundary-guarded; the gate checks _authentication_, not _entitlement_               | `docs/billing-plan.md`, `AGENTS.md` § Scope & Boundaries |
| Device sync, PowerSync                                   | Deferred, and explicitly _not_ the same thing as this gate                                                  | `docs/plan.md` § 3, `docs/sync.md`                       |
| Cloud OCR / Azure                                        | Deferred; the gate must not introduce an upload path                                                        | `AGENTS.md` § Security Notes                             |
| OAuth in the first release                               | Needs a custom URL scheme, OS protocol registration and a Supabase redirect allowlist — staged into Phase 5 | §4 D4                                                    |
| Keychain-backed token storage                            | Requires a new Rust dependency; AGENTS.md requires asking first                                             | §4 D7                                                    |
| Any change to the local SQLite schema                    | The gate needs no local schema change; AGENTS.md requires a migration + review for that                     | §4 D6                                                    |
| Any change to an existing public Tauri command signature | AGENTS.md: breaking changes need a version bump. New commands are additive and are used instead             | §6.4                                                     |

---

## 3. Current state audit

Every row is backed by a file in this repository.

### 3.1 What already exists

| Asset                  | Location                                                         | State                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supabase JS client     | `src/lib/supabase.ts`                                            | **Implemented.** `getSupabaseConfig()` → Tauri command; client cached in a module-level promise                                                                            |
| Runtime config source  | `src-tauri/src/commands/share.rs:52`                             | **Implemented but env-only.** `load_config()` reads `SUPABASE_URL` / `SUPABASE_ANON_KEY` from `std::env::var` and errors when unset                                        |
| Session hook           | `src/components/share/useAuth.ts`                                | **Implemented, share-scoped.** Exposes `{ session, user, loading, signOut }`; subscribes to `onAuthStateChange`                                                            |
| Sign-in UI             | `src/components/share/LoginScreen.tsx`                           | **Implemented, share-scoped, OAuth-only.** `signInWithOAuth` for `google` and `github`                                                                                     |
| Account table          | `supabase/migrations/0001_init.sql`                              | **Implemented.** `public.profiles` keyed to `auth.users(id)`, with `role`, `trial_ends_at`, `trial_started_at`                                                             |
| Signup trigger         | `supabase/migrations/0001_init.sql:112`                          | **Implemented.** `handle_new_user()` inserts a profile and sets `trial_ends_at = now() + interval '3 days'`                                                                |
| RLS                    | `supabase/migrations/0002_rls.sql`                               | **Implemented.** `profiles` is owner-only select/update; galleries/photos/selections have public-read policies for active galleries; `abuse_events` has no client policies |
| Storage                | `supabase/migrations/0003_storage.sql`                           | **Implemented** for gallery buckets                                                                                                                                        |
| Gallery edge functions | `supabase/functions/{gallery,select-photo,track-visit}/index.ts` | **Implemented** for the sharing feature                                                                                                                                    |
| Window model           | `src-tauri/tauri.conf.json`, `src/tauri/settings-windows.ts`     | **Implemented.** One `main` window; one `settings` window routed by hash (`#/settings/<section>`)                                                                          |

### 3.2 What is missing for a launch gate

| Gap                                      | Consequence if shipped as-is                                                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| No gate component exists                 | The app opens straight into the library                                                                                                  |
| `useAuth` lives inside the share feature | The session is fetched by `SharePage`, which is only mounted when the user opens Share                                                   |
| `LoginScreen` is OAuth-only              | No email/password path exists at all, so "sign up" cannot happen                                                                         |
| Config is env-var only                   | An installed user has no `SUPABASE_URL` / `SUPABASE_ANON_KEY` → `get_supabase_config` throws → the auth screen cannot even be configured |
| `useAuth` has no error state             | A failed refresh is indistinguishable from "signed out"                                                                                  |
| No email-verification step               | Unverified accounts can reach the sharing feature and create public galleries                                                            |
| No sign-out outside the share panel      | After the gate lands, a locked user needs a way out of a stale session                                                                   |
| `profiles` has no account-status column  | A suspended account cannot be refused by the gate                                                                                        |
| No `Account` settings section            | No home for profile, sign-out, or "delete account"                                                                                       |

---

## 4. Decisions

Each decision states the call and the reason. Where a decision is a genuine
product fork rather than a technical one, it is also listed in §14 for your
confirmation.

### D1 — The gate is a full-window state inside the existing `main` webview

Not a new window, not a modal, not an overlay. While locked, `App.tsx` renders
the auth screen instead of the shell.

_Reason:_ no new window label, no new capability, no window-lifecycle work on
top of the existing single-instance and tray logic, and identical behaviour on
Windows, macOS, Linux and Android.

### D2 — The gate covers the `settings` window as well

Both `main` and `settings*` render the same gate component.

_Reason:_ the settings window holds folders, hotkeys, the capture configuration
and the sign-out control. An ungated settings window is a bypass around the
whole rule. Because the settings window is a single routed window
(`#/settings/<section>`), the gate renders _instead of_ the routed section, not
on top of it.

### D3 — Authentication ≠ entitlement

The gate asks exactly one question: **does a valid, non-revoked session exist?**
It does not read `trial_ends_at`, `role`, or any tier.

_Reason:_ `docs/billing-plan.md` defers entitlements and marks the tier system
"not implemented". Today `SharePage.tsx:28` blocks _sharing_ on trial expiry —
that behaviour stays exactly as it is and is not extended to the app shell.
A gate that also enforced entitlements would silently turn a deferred billing
system into a shipping dependency.

### D4 — Phase 1 ships email + password only; OAuth lands in Phase 5

_Reason:_ OAuth in a Tauri webview needs four platform pieces that do not exist
today: a custom URL scheme (`snapfind://auth/callback`), an OS protocol handler
registered by the installer, a `tauri-plugin-deep-link` dependency, and a
redirect-allowlist entry in the Supabase project. That is a large surface for
one button, and each piece is a separate review item. Email/password satisfies
"signup/login" with zero platform dependencies and is the Phase 1 contract.

The existing Google/GitHub OAuth buttons are **kept** in the share panel and
relocated to the account screen in Phase 5, so no capability is lost.

### D5 — The Rust command stays the single source of Supabase config

A **new** command `get_auth_config` returns the resolved configuration. The
existing `get_supabase_config` command is left untouched so its public signature
never changes.

Resolution order:

1. `SNAPFIND_SUPABASE_URL` / `SNAPFIND_SUPABASE_ANON_KEY` — environment override, used in development.
2. Build-time baked values (`option_env!` in the Rust crate, set by the release build) — used by shipped builds.
3. Neither present → the command returns a typed `config_missing` error and the UI shows a "This build is not configured" screen.

_Reason:_ an installed user has no environment variables. The anon key is
designed to be public (RLS is the actual protection), so baking it into the
binary is the standard Supabase pattern — but the key must still come from one
place, and the backend already has that place.

### D6 — No change to the local SQLite schema

The gate's state lives in the Supabase session and in the `profiles` row. The
local `settings` table stores only non-sensitive UI preferences (for example
"last used email").

_Reason:_ AGENTS.md requires a migration file plus review for any local schema
change. The gate does not need one, so it does not get one.

### D7 — v1 persists the session in the webview's localStorage; Phase 6 moves it to the OS keychain

`supabase-js` persists the session to `localStorage` by default, and the app
already relies on that behaviour for the share feature.

_Reason:_ v1 ships with zero new dependencies. A hardened build moves the
refresh token into the OS keychain (Windows Credential Manager / macOS Keychain
/ Linux Secret Service) through a custom `storage` adapter, which needs a new
Rust dependency — AGENTS.md requires asking before adding one, so it is a
separately approved phase.

### D8 — A cached session unlocks the app even when Supabase is unreachable

If a session is cached and Supabase cannot be reached, the app unlocks and
shows an "Offline — signed in as &lt;email&gt;" banner. The session is
revalidated on the next successful call.

_Reason:_ SnapFind is local-first; the library, OCR and FTS5 search all work
with no network at all. A hard network dependency would make the app unusable
on a plane or behind a captive portal, which contradicts the product's core
property. **This is a product fork — confirmed as Q1 in §14.**

### D9 — Email verification is required before the app unlocks

A successful sign-up creates the account but leaves the gate on a "verify your
email" screen. The user clicks the link Supabase emails; the app picks the
session up through the normal auth-state channel and unlocks.

_Reason:_ the sharing feature lets any account publish a public gallery. Email
verification is the cheapest control against that abuse vector, and
`public.abuse_events` already exists to record it. **Product fork — Q2 in §14.**

### D10 — Workers pause while the gate is locked

On lock the frontend calls the existing `pause_ocr_queue`; on unlock it calls
`resume_ocr_queue`. No new backend command is needed — both already exist.

_Reason:_ an OCR worker chewing CPU behind a locked window is wasted work.
Pausing uses the existing control surface rather than adding one.

### D11 — Capture events are acknowledged while locked, not silently dropped

The smart-capture global hotkey stays registered (it is registered at process
start, before any session exists). If it fires while the app is locked, the
auth screen shows "Smart capture is available after you sign in" and the
backend discards the temp buffer with the existing `discard_captured` command.

_Reason:_ the request registry in `capture/mod.rs` tracks the request until it
is settled. Leaving it unsettled leaks a temp PNG per press. Discarding keeps
the registry clean and tells the user why nothing happened.

### D12 — An account chip in the header, and a new `account` settings section

After unlock the header shows the signed-in account. Settings gains one new
section, `#/settings/account`, holding the profile summary, sign-out, and
"delete local data and account".

_Reason:_ users must be able to sign out from a clean state, not only from
inside the share panel. The new section is a contract change to
`docs/settings-contract.md` and is listed as a required doc update in Phase 3.

### D13 — All gate copy goes through the typed i18n catalogs

Every string in the auth screen is a catalog key present in `en`, `hi` and `ar`.
No hardcoded English.

_Reason:_ the renderer i18n layer already exists with typed catalogs and a
`dir` attribute for Arabic; a new surface that skips it would be the third
locale-drift hole in the app.

---

## 5. The gate state machine

```
                        ┌──────────────────────────────────────┐
   app start ──────────▶│           booting                   │
                        │  resolve config, read cached session│
                        └───┬───────────────┬──────────────────┘
                            │               │
              config error   │               │ config ok
                            ▼               ▼
                    ┌──────────────┐   ┌──────────────────────┐
                    │ config_error │   │      restoring       │
                    │ "not built   │   │ cached session?      │
                    │  for cloud"  │   └───┬──────────────┬───┘
                    └──────────────┘       │              │
                                       yes │              │ no
                                          ▼              ▼
                                 ┌─────────────┐  ┌──────────────┐
                                 │  unlocked   │  │  signed_out  │
                                 │ (offline ok)│  │  auth screen │
                                 └──────┬──────┘  └──┬────┬──────┘
                                        │            │    │
                          sign-out /     │      submit│    │ config
                          session       │      creds │    │ changed
                          revoked       ▼            ▼    ▼
                                 ┌─────────────┐  ┌──────────────┐
                                 │  locked     │  │   error      │
                                 │ (re-gate)   │  │ (bad creds,  │
                                 └─────────────┘  │  rate limit) │
                                                └──────────────┘
```

Additional states layered on top:

| State        | Meaning                                              | Gate renders                              |
| ------------ | ---------------------------------------------------- | ----------------------------------------- |
| `unverified` | Account exists, email not confirmed                  | Verify-email screen with resend           |
| `offline`    | Unlocked from a cached session, Supabase unreachable | App shell + offline banner                |
| `suspended`  | `profiles.status = 'suspended'`                      | Account-disabled screen, sign-out offered |

---

## 6. Architecture

### 6.1 Module map

```
SnapFind/src/
  state/
    auth.ts                     # NEW  Legend-State store: status, user, error, config
  components/
    auth/
      AuthGate.tsx              # NEW  decides what renders: gate or children
      AuthScreen.tsx            # NEW  email+password sign-in / sign-up / reset
      AuthProvider.tsx          # NEW  owns session lifecycle + config bootstrap
      AccountMenu.tsx           # NEW  header chip: email + sign out
      VerifyEmailNotice.tsx     # NEW  "check your inbox" panel
    share/
      LoginScreen.tsx           # MODIFIED in Phase 5 — becomes a thin wrapper over AuthScreen
      SharePage.tsx             # MODIFIED — uses the shared session instead of its own useAuth()
      useAuth.ts                # MODIFIED — delegates to the shared auth store
```

### 6.2 The auth store

```ts
// SnapFind/src/state/auth.ts
export type AuthStatus =
  | "booting"
  | "signed_out"
  | "unverified"
  | "unlocked"
  | "offline"
  | "suspended"
  | "config_error"
  | "error";

export interface AuthState {
  status: AuthStatus;
  user: User | null;
  email: string | null;
  error: string | null; // stable AppError code, never a raw provider string
  config: AuthConfig | null; // { url, anonKey, siteUrl }
  lastVerifiedAt: number | null;
}
```

`error` holds a **stable code**, not a provider message. The UI maps the code to
an i18n key; the raw Supabase message is logged locally for diagnostics and
never rendered verbatim (provider messages are not localised and leak internals).

### 6.3 Session lifecycle

`AuthProvider` is mounted once, above the router, in `src/main.tsx`.

```
mount
  → getAuthConfig()                       # Rust command; typed error on missing config
  → status = 'booting'
  → getSupabase()                         # client from the resolved config
  → sb.auth.getSession()                  # cached session, if any
      → session found → status = 'unlocked' (or 'offline' if the network probe failed)
      → no session     → status = 'signed_out'
  → sb.auth.onAuthStateChange(...)        # SIGNED_IN / SIGNED_OUT / TOKEN_REFRESHED / USER_UPDATED
      → SIGNED_IN     → if !emailConfirmed → 'unverified'
                       else                → 'unlocked'
      → SIGNED_OUT    → 'signed_out'
      → TOKEN_REFRESHED → 'unlocked', lastVerifiedAt = now
  → window focus/blur → visibilitychange → refreshSession()   # pick up a verification click
```

**Verification pickup.** The user clicks the email link in a browser. Supabase
redirects to the app's configured redirect URL. Because the gate has no deep-link
handler in Phase 1 (D4), the redirect target is a plain HTTPS page; the click
confirms the address server-side, and the app picks up the confirmed session on
its next `refreshSession()` — triggered by window focus, and by a visible
"Check again" button on the verify screen. Phase 5 replaces this with a proper
`snapfind://` callback.

**Refresh failure.** `refreshSession()` that fails because of a network error
sets `offline` and keeps the user unlocked (D8). A refresh that fails because
the token was _revoked_ sets `signed_out` and re-gates.

### 6.4 Backend (Rust) — additive only

New module `src-tauri/src/commands/auth.rs`:

| Command           | Payload                           | Result                                  | Notes                                                                                                                                                                         |
| ----------------- | --------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_auth_config` | —                                 | `{ url, anonKey, siteUrl, configured }` | Resolution order per D5. `configured: false` instead of an error when nothing is baked or set, so the UI can show the "not configured" screen without parsing an error string |
| `get_auth_state`  | —                                 | `{ lastVerifiedAt, lastEmail }`         | Non-sensitive UI preferences; stored in the existing local `settings` table — **no schema change**                                                                            |
| `set_auth_state`  | `{ lastEmail?, lastVerifiedAt? }` | `void`                                  | Same storage                                                                                                                                                                  |

No existing command signature changes. `get_supabase_config` stays as it is,
still serving the gallery upload path.

Registration in `src-tauri/src/lib.rs` (additive):

```rust
commands::auth::get_auth_config,
commands::auth::get_auth_state,
commands::auth::set_auth_state,
```

Build-time baking: add to `src-tauri/build.rs`

```rust
fn main() {
    println!("cargo:rustc-env=SNAPFIND_SUPABASE_URL={}", std::env::var("SNAPFIND_SUPABASE_URL").unwrap_or_default());
    println!("cargo:rustc-env=SNAPFIND_SUPABASE_ANON_KEY={}", std::env::var("SNAPFIND_SUPABASE_ANON_KEY").unwrap_or_default());
    println!("cargo:rerun-if-env-changed=SNAPFIND_SUPABASE_URL");
    println!("cargo:rerun-if-env-changed=SNAPFIND_SUPABASE_ANON_KEY");
}
```

and read them with `option_env!("SNAPFIND_SUPABASE_URL")` in `commands/auth.rs`.

### 6.5 Supabase changes

New migration `supabase/migrations/0005_auth_gate.sql`:

```sql
-- Account lifecycle fields the launch gate needs.
alter table public.profiles
  add column if not exists status          text not null default 'active',
  add column if not exists email_verified_at timestamptz,
  add column if not exists last_seen_at    timestamptz;

-- The gate refuses an account whose status is not 'active'.
create or replace function public.handle_new_user_gate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.profiles
     set email_verified_at = case
           when new.email_confirmed_at is not null then new.email_confirmed_at
           else null end
   where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row execute function public.handle_new_user_gate();
```

RLS additions (append to `0005_auth_gate.sql`, **do not** edit `0002_rls.sql`,
which is already applied):

```sql
-- A user may read their own status; a status of 'suspended' is still readable
-- so the client can render the account-disabled screen.
create policy "Profiles are viewable by owner"
  on public.profiles for select to authenticated
  using (auth.uid() = id);
```

(The owner-only select policy already exists from `0002_rls.sql`; the gate reads
`status` and `email_verified_at` through that same policy — no new policy is
required. This block is listed only so the migration file is self-documenting.)

**Email confirmation must be enabled in the Supabase project** (Dashboard → Authentication → Providers → Email → "Confirm email"). This is a project setting, not a migration, and it is part of the deployment prerequisites in §14.

### 6.6 The gate component

```tsx
// SnapFind/src/components/auth/AuthGate.tsx  (shape, not final code)
export function AuthGate({ children }: { children: ReactNode }) {
  const status = useSelector(() => auth$.status.get());

  if (status === "unlocked" || status === "offline") return <>{children}</>;
  if (status === "booting") return <BootSkeleton />;
  if (status === "config_error") return <ConfigMissingScreen />;
  if (status === "suspended") return <AccountSuspendedScreen />;
  if (status === "unverified") return <VerifyEmailNotice />;
  return <AuthScreen />; // signed_out | error
}
```

The gate is mounted in `src/main.tsx` around the routed app so that **both**
windows are covered by construction — the settings window is a separate
webview but renders the same `AuthGate` at its root.

### 6.7 Frontend bootstrap changes to `src/lib/supabase.ts`

```ts
createClient(cfg.url, cfg.anonKey, {
  auth: {
    persistSession: true, // v1: localStorage (D7)
    autoRefreshToken: true,
    detectSessionInUrl: true, // Phase 5 deep-link pickup
    flowType: "pkce", // required for the Phase 5 OAuth path
  },
});
```

`flowType: 'pkce'` is set now so Phase 5 does not change the auth client's
configuration underneath a live session.

---

## 7. Surface-by-surface behaviour

| Surface                      | Locked                                                                              | Unlocked                                       |
| ---------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------- |
| `main` window                | Auth screen replaces the whole shell — no library, no search bar, no header toolbar | Full shell as today                            |
| `settings` window            | Auth screen replaces the routed section                                             | Routed section, plus the new `account` section |
| Tray → "Search SnapFind"     | Shows + focuses `main`; the auth screen is what the user sees                       | Same, focused on the search input              |
| Tray → "Smart capture"       | Shows the "sign in first" hint; temp buffer discarded (D11)                         | Capture modal as today                         |
| Tray → "Settings"            | Opens the settings window on the auth screen                                        | Opens the routed section                       |
| Tray → "Re-index"            | Disabled; the command is not invoked                                                | Enabled                                        |
| Tray → "Quit"                | Always enabled                                                                      | Always enabled                                 |
| Global hotkey `Ctrl+Shift+F` | Shows + focuses `main` (auth screen)                                                | Shows + focuses the search input               |
| Global hotkey `Ctrl+Shift+S` | Shows the "sign in first" hint (D11)                                                | Smart capture                                  |
| OCR queue                    | Paused via the existing `pause_ocr_queue`                                           | Resumed via `resume_ocr_queue`                 |
| Capture watcher              | Keeps indexing locally (no network), emits no UI                                    | Unchanged                                      |
| Single-instance launch       | Focuses the existing window — which may be the auth screen                          | Unchanged                                      |

---

## 8. Error and edge-case catalogue

| #   | Condition                                      | User sees                                                                                | Backend / store action                                      |
| --- | ---------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| E1  | Supabase config missing at build               | "This build is not configured for cloud sign-in" + a support line with the build version | `status = 'config_error'`; no network call attempted        |
| E2  | No network on launch, cached session present   | App unlocks with an "Offline" banner; everything local works                             | `status = 'offline'`                                        |
| E3  | No network on launch, no cached session        | Auth screen with an "offline — retry" strip; the form stays disabled until reachable     | `status = 'signed_out'` + `offline = true`                  |
| E4  | Wrong password                                 | "Email or password is incorrect" — deliberately vague, no account enumeration            | `status = 'error'`, `error = 'invalid_credentials'`         |
| E5  | Email not registered                           | Same message as E4                                                                       | `error = 'invalid_credentials'`                             |
| E6  | Email not confirmed                            | Verify-email screen with a resend button and a cooldown                                  | `status = 'unverified'`                                     |
| E7  | Rate limited by Supabase                       | "Too many attempts — try again in N seconds" with a live countdown                       | `error = 'rate_limited'`, retry disabled until the cooldown |
| E8  | Account suspended (`profiles.status`)          | "This account is disabled" + sign-out                                                    | `status = 'suspended'`                                      |
| E9  | Token revoked server-side while running        | The app re-gates immediately, mid-session                                                | `SIGNED_OUT` event → `status = 'signed_out'`                |
| E10 | Sign-up with an existing email                 | "That email is already registered — log in instead" with a one-click switch              | `error = 'email_taken'`                                     |
| E11 | Password reset requested                       | Neutral confirmation, identical whether or not the email exists                          | no enumeration                                              |
| E12 | Window closed while locked                     | App stays in the tray; relaunch shows the gate again                                     | —                                                           |
| E13 | Clock skew makes the access token look expired | Refresh is attempted once, silently; on failure → E9                                     | `lastVerifiedAt` not updated                                |
| E14 | Supabase returns a 5xx during refresh          | Existing session is kept (offline banner), error is not surfaced as a sign-out           | `status = 'offline'`                                        |

---

## 9. Internationalisation

New catalog keys, present in `en`, `hi` and `ar`:

```
auth.gate.title              auth.signin.title            auth.signin.submit
auth.gate.subtitle           auth.signin.emailLabel       auth.signin.passwordLabel
auth.gate.footer             auth.signup.title            auth.signup.submit
auth.gate.offlineBanner      auth.signup.confirmHint      auth.signup.passwordHint
auth.gate.configMissing      auth.reset.title             auth.reset.submit
auth.gate.suspended          auth.reset.sent              auth.verify.title
auth.gate.accountMenu        auth.verify.resend           auth.verify.checkAgain
auth.error.invalidCreds      auth.verify.resentIn         auth.error.rateLimited
auth.error.emailTaken        auth.error.network           auth.error.generic
auth.error.passwordWeak      auth.offline.badge
auth.account.email           auth.account.signOut         auth.account.title
auth.account.signedInAs      auth.account.deleteAccount   auth.account.deleteWarning
```

Rules:

- No provider message is ever rendered raw; every error path resolves to one of
  the `auth.error.*` keys.
- The placeholder for the search field currently reads
  `Search text in images… (Ctrl+K)` in all three catalogs. The gate does not
  change it, but see §15 R7 — the in-app `Ctrl+K` focus shortcut and the global
  `Ctrl+Shift+F` summon shortcut are two different things and the copy should
  eventually name both.
- Arabic needs `dir="rtl"` on the gate root; the existing i18n layer already
  manages the document `dir` attribute.

---

## 10. Accessibility

- The auth screen is a `<form>`; `Enter` submits.
- Every field has a `<label>` bound with `htmlFor`, not a placeholder-as-label.
- Errors are announced with `role="alert"`; status changes (signed in, offline,
  signed out) use `aria-live="polite"`.
- The submit button shows a spinner and `aria-busy` while the request is in
  flight, and is disabled during the cooldown.
- The focus trap moves into the auth screen on lock and returns to the search
  input on unlock.
- The account chip in the header is a `<button>` with an accessible name that
  includes the email; sign-out is reachable by keyboard alone.
- Colour contrast: the gate uses the same slate/indigo palette as the rest of
  the app and must pass WCAG AA in both themes.
- The offline banner is not colour-only — it carries an icon and text.

---

## 11. Security review

| Item                   | Position                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anon key in the binary | Acceptable and standard — the anon key is designed to be public; RLS is the control. It grants no access without a user JWT.                                                                                                                                                                                                                                                                                |
| Refresh token storage  | v1 `localStorage` (D7) — a known weakness on a shared machine; Phase 6 moves it to the OS keychain. The risk window is documented, not hidden.                                                                                                                                                                                                                                                              |
| Token in logs          | Never. `error` holds a stable code; provider strings are logged at `debug` with no token material.                                                                                                                                                                                                                                                                                                          |
| RLS                    | Unchanged. The gate reads only `profiles` rows where `auth.uid() = id`, which `0002_rls.sql` already permits. No new table access is requested.                                                                                                                                                                                                                                                             |
| CSP                    | `tauri.conf.json` currently sets `"csp": null`. The gate makes network calls to Supabase from the webview. Recommended CSP (Phase 2): `default-src 'self'; connect-src 'self' https://*.supabase.co wss://*.supabase.co; img-src 'self' data: blob: https://*.supabase.co; style-src 'self' 'unsafe-inline'`. Changing CSP is a config change to a shipped manifest and should be reviewed before it lands. |
| Capability file        | Phase 1 needs **no** change. Phase 5 (OAuth deep link) needs `core:default` plus the deep-link plugin permission — AGENTS.md requires explicit review of `src-tauri/capabilities/default.json` before that change.                                                                                                                                                                                          |
| Enumeration            | E4/E5 return one identical message; E11 is neutral.                                                                                                                                                                                                                                                                                                                                                         |
| Brute force            | Relying on Supabase's rate limits; the client mirrors them with a local cooldown (E7). A server-side per-IP limit is a dashboard setting, listed in §14.                                                                                                                                                                                                                                                    |
| Local data             | The gate never touches the local library. Locking the app does not delete, move or hide a single image or OCR row.                                                                                                                                                                                                                                                                                          |
| Sign-out               | Clears the Supabase session **and** the cached auth state, so a relaunch does not silently re-unlock.                                                                                                                                                                                                                                                                                                       |

---

## 12. Test matrix

### 12.1 Frontend (Vitest, colocated `*.test.tsx`)

| Test                                                                        | File                                      |
| --------------------------------------------------------------------------- | ----------------------------------------- |
| Gate renders the auth screen when `signed_out`                              | `src/components/auth/AuthGate.test.tsx`   |
| Gate renders children when `unlocked` and when `offline`                    | same                                      |
| Gate renders the config-error screen when the config is missing             | same                                      |
| `AuthScreen` validates email format and password strength before submitting | `src/components/auth/AuthScreen.test.tsx` |
| `AuthScreen` shows `auth.error.invalidCreds` for a rejected sign-in         | same                                      |
| `AuthScreen` switches between sign-in and sign-up without losing the email  | same                                      |
| Resend-cooldown disables the button and counts down                         | same                                      |
| The store maps `SIGNED_OUT` to `signed_out` and re-gates                    | `src/state/auth.test.ts`                  |
| A failed refresh keeps `unlocked` and sets `offline`                        | same                                      |
| A revoked session sets `signed_out`                                         | same                                      |
| `unverified` shows the verify screen and a resend action                    | `src/state/auth.test.ts`                  |
| Sign-out clears the session and the cached state                            | same                                      |
| Every `auth.*` key exists in `en`, `hi` and `ar`                            | `src/lib/i18n/i18n.test.tsx`              |
| `SharePage` uses the shared session rather than mounting its own            | `src/components/share/share.test.tsx`     |

### 12.2 Rust

| Test                                                                      | Location                                    |
| ------------------------------------------------------------------------- | ------------------------------------------- |
| `get_auth_config` prefers the environment override                        | `src-tauri/src/commands/auth.rs` unit tests |
| `get_auth_config` falls back to the baked value                           | same                                        |
| `get_auth_config` reports `configured: false` when neither is present     | same                                        |
| `get_auth_state` / `set_auth_state` round-trip through the settings table | same                                        |

### 12.3 Supabase

| Check                                                        | How                                                            |
| ------------------------------------------------------------ | -------------------------------------------------------------- |
| `0005_auth_gate.sql` applies cleanly                         | `supabase db push` against a scratch project                   |
| `handle_new_user` still creates a profile with a 3-day trial | `select * from public.profiles` after a signup                 |
| The confirm-email trigger sets `email_verified_at`           | update `auth.users.email_confirmed_at` and re-read the profile |
| RLS still blocks reading another user's profile              | query `profiles` as user A for user B's id → zero rows         |
| A suspended account is refused by the gate                   | set `profiles.status = 'suspended'`, re-read from the app      |

### 12.4 Manual acceptance pass

1. Cold start with no cached session → auth screen, **no library visible**.
2. Sign up → "check your email" screen → click the link → app unlocks.
3. Restart the app → still unlocked (session persisted).
4. Sign out → auth screen → restart → still locked.
5. Disable the network → restart → app unlocks with the offline banner (D8).
6. Disable the network with no cached session → auth screen, form disabled, retry strip.
7. Press `Ctrl+Shift+S` while locked → the "sign in first" hint appears, no capture modal.
8. Open the settings window while locked → auth screen, not the routed section.
9. Rotate the window to a narrow width → the auth screen reflows without horizontal scroll.
10. Switch the UI language to Hindi and Arabic → every gate string is translated.

### 12.5 Commands used for verification

```bash
cd SnapFind/
npm run typecheck          # TS types
npm run lint               # ESLint
npm run test               # Vitest — 340 tests across 44 files today
npm run build              # production frontend build
cd src-tauri && cargo test && cargo fmt --check && cargo check
```

---

## 13. Rollout phases

Each phase ends with a definition of done. Phases 1–4 are the launch gate;
Phases 5–6 are the hardening work.

### Phase 0 — Decision and configuration

- **Scope:** confirm the four forks in §14; provision the Supabase project; enable email confirmation; create the build secrets in the release pipeline.
- **DoD:** decisions recorded in this document; `SNAPFIND_SUPABASE_URL` / `SNAPFIND_SUPABASE_ANON_KEY` available to the build; a test user can sign up in the Supabase dashboard.

### Phase 1 — Backend config plumbing

- **Scope:** `src-tauri/src/commands/auth.rs`, `src-tauri/build.rs`, registration in `lib.rs`, `src/tauri/commands.ts` wrappers.
- **Files:** `src-tauri/src/commands/auth.rs` (new), `src-tauri/src/commands/mod.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs` (new), `SnapFind/src/tauri/commands.ts`.
- **DoD:** `get_auth_config` returns the baked config in a release build; `configured: false` in a build with no secrets; Rust tests pass.

### Phase 2 — Frontend auth core

- **Scope:** `src/state/auth.ts`, `src/components/auth/{AuthProvider,AuthGate,AuthScreen,VerifyEmailNotice}.tsx`, `src/main.tsx`, `src/lib/supabase.ts`.
- **DoD:** the app cannot reach the library without a session; the store unit tests pass; `en`/`hi`/`ar` catalogs contain every `auth.*` key.

### Phase 3 — Surface wiring

- **Scope:** `src/App.tsx` (header chip), `src/components/app/HeaderActions.tsx`, `src/components/settings/windows/AccountWindow.tsx` (new), `src/tauri/settings-windows.ts` (new `account` route), `src/components/settings/windows/HubWindow.tsx` (new section row), `docs/settings-contract.md` (updated), `src/components/share/{SharePage,useAuth,LoginScreen}.tsx`.
- **DoD:** every surface in §7 behaves as specified; sign-out works from the header and from Settings → Account; the capture hint appears while locked.

### Phase 4 — Supabase migration

- **Scope:** `supabase/migrations/0005_auth_gate.sql`, the confirm-email trigger, `profiles.status`.
- **DoD:** migration applies on a scratch project; RLS checks in §12.3 pass; email confirmation is enabled on the project.

### Phase 5 — OAuth (Google, GitHub, Apple)

- **Scope:** `tauri-plugin-deep-link` dependency (**ask first** — AGENTS.md), OS protocol registration in the installer, `snapfind://auth/callback` redirect allowlist in Supabase, `detectSessionInUrl` pickup, the OAuth buttons on the auth screen.
- **DoD:** OAuth completes on Windows, macOS and Linux and the session lands in the app without a manual refresh; the deep-link capability change is reviewed and committed separately.

### Phase 6 — Token hardening

- **Scope:** OS keychain storage for the refresh token via a custom `storage` adapter (**ask first** — new Rust dependency).
- **DoD:** no token material in `localStorage`; the app still restores a session across restarts; the migration from the v1 storage path is handled for existing users.

### Phase 7 — Polish

- **Scope:** CSP, offline banner copy, a11y pass, manual acceptance checklist in §12.4 run on all three desktop platforms.
- **DoD:** the §12.4 checklist passes end to end; `docs/security-plan.md` and `docs/plan.md` statuses are updated to reflect what is now implemented.

---

## 14. Open decisions and deployment prerequisites

**Four forks need your call before Phase 2 starts.** Each has a recommended
answer; the recommendation is my judgement, not a technical constraint.

| #   | Question                                                                   | Recommended                             | Consequence of the other answer                                                                                                        |
| --- | -------------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | If the internet is down and a session is cached, does the app unlock? (D8) | **Yes — unlock with an offline banner** | Answering "no" makes the app unusable offline, which breaks the local-first property the whole product is built on                     |
| Q2  | Must the email be confirmed before the app unlocks? (D9)                   | **Yes**                                 | Answering "no" ships an unverified-account path straight into the public-gallery feature                                               |
| Q3  | Does OAuth ship in the first release? (D4)                                 | **No — Phase 5**                        | Answering "yes" pulls the deep-link plugin, the protocol registration and the installer change into the critical path                  |
| Q4  | Is the 3-day trial still meaningful now that signup is mandatory?          | **Keep the mechanic, reword the copy**  | The current copy — _"A 3-day trial starts on signup"_ in `LoginScreen.tsx` — reads oddly when signup is the way in rather than a bonus |

**Deployment prerequisites (not optional, and not committable):**

- The Supabase project URL and anon key for the shipping environment.
- Email confirmation enabled on that project.
- A redirect-allowlist entry for the Phase 5 callback URL.
- Rate-limit configuration for the email/password provider.
- The build pipeline able to inject `SNAPFIND_SUPABASE_URL` and
  `SNAPFIND_SUPABASE_ANON_KEY` — these are **not** secrets, but they are
  deployment-specific and must never be hardcoded in the repository.

---

## 15. Risks

| #   | Risk                                                                                                                                | Severity | Mitigation                                                                                                        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------- |
| R1  | The gate makes the app unusable without a network                                                                                   | High     | D8 offline grace (Q1); local-first remains intact                                                                 |
| R2  | Existing users (this machine has 5,844 indexed images) are locked out until they sign up                                            | Medium   | The gate never touches the local library; the auth screen states that explicitly so users know their data is safe |
| R3  | Shipping with the env-var-only config would break every installed build                                                             | High     | D5 resolution order plus the `config_error` state (E1)                                                            |
| R4  | A compromised anon key is a support burden even though it is not a secret                                                           | Low      | Document it as public-by-design; the RLS policies are the control                                                 |
| R5  | v1 `localStorage` token storage is weak on a shared machine                                                                         | Medium   | D7 / Phase 6; the risk window is documented rather than hidden                                                    |
| R6  | The gate adds a network round trip to every cold start                                                                              | Low      | The shell skeleton renders immediately; the local library is read only after the gate resolves                    |
| R7  | The search field advertises `Ctrl+K` (in-app focus) while the global summon shortcut is `Ctrl+Shift+F`; the two are easy to confuse | Low      | Copy fix in Phase 7, naming both                                                                                  |
| R8  | The capture hotkey is global and fires before any session exists                                                                    | Low      | D11 — acknowledge and discard rather than leak a temp buffer per press                                            |
| R9  | A `csp: null` manifest with network access from the webview is a standing hardening gap                                             | Medium   | CSP proposed in §11, applied in Phase 7                                                                           |
| R10 | Making signup mandatory is a material product change to a local-first app                                                           | —        | Q1–Q4 in §14 are the levers; this plan keeps the local library entirely under the user's control at every point   |

---

## 16. Related documents

| Topic                                                | File                                        |
| ---------------------------------------------------- | ------------------------------------------- |
| Scope authority                                      | `docs/plan.md`                              |
| Billing and entitlement boundary                     | `docs/billing-plan.md`                      |
| Auth, RLS and threat model                           | `docs/security-plan.md`                     |
| Settings window contract (the new `account` section) | `docs/settings-contract.md`                 |
| Sharing feature that already uses this auth stack    | `docs/photo-management.md`                  |
| Gallery schema and RLS                               | `supabase/migrations/000{1,2,3,4}*.sql`     |
| Database and migrations                              | `docs/database-plan.md`, `docs/database.md` |
| Testing strategy                                     | `docs/testing-plan.md`                      |
| i18n                                                 | `docs/i18n-plan.md`                         |
| Repository rules and boundaries                      | `AGENTS.md`                                 |
