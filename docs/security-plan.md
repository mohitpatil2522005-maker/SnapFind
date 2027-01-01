---
title: Security & Privacy Plan
description: Threat model, security controls, encryption, privacy settings, incident response, compliance mapping, and vendor security for PhotoText Search.
status: partial
last_updated: 2026-11-27
tags: [security, privacy, encryption, threat-model]
---

## Table of contents

- [Threat Model](#threat-model)
- [Security Controls](#security-controls)
- [Privacy Controls](#privacy-controls)
- [Incident Response Plan](#incident-response-plan)
- [Compliance Mapping](#compliance-mapping)
- [Security Testing](#security-testing)
- [Key Management](#key-management)
- [Audit Log (Security Events)](#audit-log-security-events)
- [Vendor Security](#vendor-security)
- [Security Checklist (Per Release)](#security-checklist-per-release)
- [Implementation Status](#implementation-status)
- [Related Documents](#related-documents)

---

# Security & Privacy Plan

> **Re-audited implementation status (2026-12-30)** — Local OCR/indexing are implemented, and optional Jina ranking, Supabase photo sharing, cloud OCR (behind config) and Razorpay billing (behind config) are the live/time-gated network paths. The local database is plaintext SQLite by default; SQLCipher is opt-in behind `--features encrypted` (`rusqlite/bundled-sqlcipher-vendored-openssl`) with passphrase from env/keyring. The capability file grants `core:default`, `opener:default`, `dialog:default`, `deep-link:default` plus scoped fs appdata permissions (and desktop-only autostart); `shell:allow-execute` and `fs:default` were removed. A strict CSP is set in `tauri.conf.json` (`csp` + `devCsp`). `.github/workflows/ci.yml`, `security.yml` and `release.yml` run frontend/Linux Rust checks, dependency/secret scans, and tagged release builds; signing/notarization is still not configured and `tauri-plugin-updater` is registered with an endpoint but an empty `pubkey`. Supabase auth/RLS code and migrations exist for gallery sharing, but this is not device sync and has not had a live security audit. This remains a target specification; do not treat proposed controls below (such as certificate pinning or the unshipped passphrase prompt) as implemented.

## Threat Model

### Assets to Protect

| Asset                            | Sensitivity  | Impact if Compromised                                |
| -------------------------------- | ------------ | ---------------------------------------------------- |
| User images (local files)        | **Critical** | Personal photos, screenshots, documents, credentials |
| OCR extracted text               | **Critical** | Passwords, PII, financial data, private messages     |
| Search index (SQLite)            | **High**     | Reconstructs image content, reveals interests/habits |
| User credentials (Supabase Auth) | **High**     | Account takeover, data access                        |
| Sync data (encrypted index)      | **Medium**   | Partial content reconstruction                       |
| Device identifiers               | **Low**      | Tracking, fingerprinting                             |

### Threat Actors

| Actor                           | Capability           | Motivation                       |
| ------------------------------- | -------------------- | -------------------------------- |
| Malicious app/extension         | Local code execution | Steal images/text                |
| Network attacker                | MITM, DNS spoofing   | Intercept sync/API calls         |
| Cloud provider (Supabase/Azure) | Full backend access  | Legal compulsion, insider threat |
| Device thief                    | Physical access      | Extract local DB                 |
| User error                      | Accidental sharing   | Data leakage                     |

---

## Security Controls

### 1. Local-First Architecture (Primary Defense)

- Local OCR and local-library indexing are the default.
- Optional Jina ranking is a remote feature: depending on enabled channels it sends OCR text and/or image previews to Jina.
- Supabase gallery sharing uploads user-selected photos to the configured Supabase project.
- Azure cloud OCR and device sync are deferred/unimplemented.

> **Re-audited status (2026-11-27):** Jina ranking and Supabase gallery sharing are network features in source. Do not describe the entire app as offline-only or claim Azure OCR/sync is available. Review the specific consent, transmission, retention and deletion behavior of each live network path.

### 2. Encryption

#### At Rest (Local)

| Data       | Method                    | Key Management                                              |
| ---------- | ------------------------- | ----------------------------------------------------------- |
| SQLite DB  | SQLCipher (AES-256)       | PBKDF2-HMAC-SHA256, 100k iterations, per-device random salt |
| Thumbnails | Encrypted in DB (BLOB)    | Same as DB                                                  |
| Settings   | Plaintext (non-sensitive) | N/A                                                         |

> **Status:** SQLCipher is a **stub** today — the `encrypted` feature exists but the DB is plaintext at rest. Encryption wiring is planned ([SQLCipher wiring](./deployment-plan.md) is planned). Do not rely on at-rest encryption yet.

**Key Derivation**:

```text
master_key = PBKDF2(user_passphrase || device_id, salt, 100000, 32)
```

- Free tier: Optional passphrase (stored in OS keychain/Keystore)
- Plus tier: Required passphrase, biometric unlock (FaceID/TouchID/Windows Hello/Android BiometricPrompt)

#### In Transit

| Channel       | Protocol        | Verification                              |
| ------------- | --------------- | ----------------------------------------- |
| Supabase API  | HTTPS (TLS 1.3) | Certificate pinning (SHA256 of leaf cert) |
| Azure OCR     | HTTPS (TLS 1.3) | Standard CA validation                    |
| PowerSync     | WSS (TLS 1.3)   | JWT auth + TLS                            |
| Tauri Updater | HTTPS           | Minisign signature verification           |

> **Status:** `tauri-plugin-updater` is registered and `plugins.updater` exists in `tauri.conf.json` with an endpoint (`https://update.snapfind.app/v1/update`) but an empty `pubkey`, so signature-verified in-place updates do not work yet. CI runs `npm audit` and Linux Rust checks plus `security.yml` scans. Input limits are enforced (`commands/search.rs` text ≤1000 chars / page ≤500; `utils/image.rs` ≤50 MP / ≤256 MB; `commands/backup.rs` ≤64 MB). Certificate pinning, encrypted backup format, and remaining dependency-policy tooling stay planned.

#### In Use (Cloud OCR)

```text
User enables cloud OCR
    ↓
Image uploaded to Supabase Storage (SSE-AES256)
    ↓
Edge Function calls Azure Read API (HTTPS, API key in Vault)
    ↓
Azure processes → returns text (no image retention per Microsoft)
    ↓
Edge Function deletes image from Storage
    ↓
Result stored locally + optionally synced (encrypted)
```

> **Status:** Cloud OCR is implemented as an opt-in, off-by-default fallback (`ocr/cloud.rs`): it is called only after local OCR fails, only when `cloud_ocr_enabled=true` and `cloud_ocr_endpoint` points at the user's own Supabase Edge Function holding the Azure key server-side (the app never talks to Azure directly or ships credentials). Live use needs the user's endpoint; credit deduction/billing and broader consent UX remain deferred.

### 3. Authentication & Authorization

#### Supabase Auth

- Email/password (bcrypt, 12 rounds)
- OAuth: Google, Apple (no password stored)
- Magic links (email, 15-min expiry)
- MFA: TOTP (optional, recommended for Plus)
- Session: JWT (1 hour access, 30 day refresh)
- RLS: All queries filtered by `auth.uid()`

> **Re-audited status:** Supabase Auth client code and RLS/storage migrations exist for the separate gallery-sharing feature (`supabase/`, `src/components/share/`, `src-tauri/src/commands/share.rs`). Their deployed configuration and policies have not been independently verified. This does not implement `user_id` ownership for local library rows or device sync; sync remains deferred.

#### Device Pairing (Sync)

```
Desktop: Generate QR code (ephemeral keypair + user_id)
    ↓
Mobile: Scan QR → verify signature → exchange public keys
    ↓
Both: Derive shared secret (X25519) → encrypt sync payloads
    ↓
PowerSync uses JWT (user-scoped) for server auth
```

> **Status:** Device pairing and sync are not implemented (deferred).

### 4. Data Minimization

| Principle                  | Implementation                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Collect only what's needed | No analytics by default; opt-in telemetry (Plausible, no PII)                                                                  |
| Delete when done           | Azure cloud OCR is not implemented; validate retention/deletion behavior separately for live Jina and gallery-sharing features |
| Local over cloud           | Local library indexing/search works without remote AI; Jina ranking and Supabase gallery sharing require network access        |
| User controls retention    | Settings: auto-delete indexed items after N days                                                                               |

### 5. Input Validation & Sanitization

| Vector        | Mitigation                                                         |
| ------------- | ------------------------------------------------------------------ |
| File paths    | Canonicalize, restrict to watched folders, no path traversal       |
| Image parsing | `image` crate (memory-safe), limits ≤50 MP / ≤256 MB, format validation |
| OCR input     | Base64 decode with size limit, reject malformed                          |
| Search query  | FTS5 parameterized (no injection), length limit (1000 chars), page ≤500  |
| Sync payload  | JSON schema validation, size limits per bucket                     |
| Settings      | JSON schema, type coercion                                         |

### 6. Dependency Security

```toml
# Cargo.toml
[package]
# ...
rust-version = "1.85"

[dependencies]
# Audit: cargo audit (GitHub Action weekly)
# Deny: cargo deny check (licenses, bans, sources)
```

```json
// package.json
{
  "scripts": {
    "audit": "npm audit --audit-level=high",
    "audit:fix": "npm audit fix"
  }
}
```

**Policy**:

- `cargo audit` in CI (fail on HIGH/CRITICAL)
- `npm audit` in CI (fail on HIGH/CRITICAL)
- Dependabot alerts → auto-PR within 24h
- Pin transitive deps via `Cargo.lock` + `package-lock.json`
- No `git` dependencies without pinned rev (except `tauri-plugin-device-ai-apis`)

> **Status:** `.github/workflows/ci.yml` runs `npm audit --audit-level=moderate` and standard frontend/Rust build checks. `cargo audit`, `cargo geiger`, `cargo deny`, Dependabot policy, SAST-specific tooling and secret scanning are not yet configured.

### 7. Platform Hardening

#### Tauri Capabilities (Minimal)

```json
// tauri.conf.json
"capabilities": [
  {
    "identifier": "core",
    "permissions": [
      "core:default",
      "opener:default",
      "global-shortcut:default",
      "dialog:default"
    ]
  }
]
```

> **Status (updated 2026-12-15, verified against `src-tauri/capabilities/default.json`):** the live allow-list is `core:default`, `opener:default`, `dialog:default`, **`fs:default`**, `fs:allow-read-file`, `fs:allow-write-file`, `fs:allow-mkdir`, `fs:allow-appdata-read-recursive`, `fs:allow-appdata-write-recursive`, `fs:scope-appdata-recursive`, plus scoped `core:webview`/`core:window` permissions for the `main` and `settings*` windows. `global-shortcut:default` is **not** in the file (shortcuts are registered directly by the Rust plugin). `shell:allow-execute` was **removed** (2026-12-15): no webview code imports plugin-shell and `qr/sidecar.rs` spawns via `std::process::Command`. A strict CSP is now configured in `tauri.conf.json` (formerly `null`); it allows the Razorpay checkout script/iframe, Supabase https/wss, `data:` thumbnails and WASM (`'wasm-unsafe-eval'`, needed by onnxruntime-web) — re-smoke-test those flows after any policy change. Remaining hardening: `fs:*` command permissions are still broad (scope-gated to appdata), and the local DB stays plaintext SQLite (no SQLCipher).

#### Windows

- MSIX: `runFullTrust` only for file system access
- No registry writes outside AppData
- Firewall: No inbound listeners

> **Status:** No code signing/MSIX publishing exists yet (deployment planned).

#### macOS

- Hardened Runtime enabled
- Entitlements: `com.apple.security.files.user-selected.read-write`, `com.apple.security.network.client`
- No `com.apple.security.cs.allow-unsigned-executable-memory`

> **Status:** Notarization not configured yet.

#### Linux

- AppImage: No sandbox escape (runs unprivileged)
- Flatpak: `--filesystem=home:ro` for watched folders only

#### iOS

- App Sandbox enforced
- Keychain for credentials (kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly)
- No background modes except `BGProcessingTask`

> **Status:** iOS not implemented (mobile deferred).

#### Android

- `android:allowBackup="false"` (encrypted DB not backup-safe)
- `android:networkSecurityConfig` (cert pinning)
- Scoped Storage (MediaStore only, no raw paths)
- No `android:exported="true"` without permission

> **Status:** Android not implemented (mobile deferred).

---

## Privacy Controls

### User-Facing Settings

| Setting                | Default                    | Description                                    |
| ---------------------- | -------------------------- | ---------------------------------------------- |
| Telemetry              | **Off**                    | Anonymous usage stats (Plausible, no IP)       |
| Crash Reporting        | **On**                     | Sentry (scrubbed: no image paths, no OCR text) |
| Auto-Import            | **Off**                    | Watch folders for new images                   |
| Screenshot Auto-Detect | **On**                     | Auto-add `Pictures/Screenshots`                |
| Cloud OCR              | **Off**                    | Requires Plus, explicit per-batch              |
| Sync                   | **Off**                    | Requires Plus, manual device pairing           |
| Local Encryption       | **Off (Free) / On (Plus)** | Passphrase + biometric                         |
| Data Retention         | **Forever**                | Auto-delete after 30/90/365 days               |

> **Status:** Settings keys `theme`, `language`, `auto_import_enabled`, `auto_import_folders`, `ocr_languages`, `ocr_confidence_threshold`, `screenshot_folder_auto_detect`, `telemetry_enabled`, `crash_reporting_enabled`, `sync_enabled`, `sync_mode`, `max_thumbnail_size` are seeded in `002_tags.sql`. `onboarding_completed` / `onboarding_step` are **not** seeded.

### Data Access & Portability

| Right         | Implementation                                                    |
| ------------- | ----------------------------------------------------------------- |
| Access        | Settings → "Export My Data" → JSONL (images, OCR, tags, settings) |
| Rectification | Edit tags, re-process OCR, delete images                          |
| Erasure       | Settings → "Delete Account" → purges local + cloud (Supabase)     |
| Portability   | Export format documented, import supported                        |

### Children's Privacy

- App rated 13+ (no COPPA/GDPR-K concerns)
- No targeted advertising
- No profiling

---

## Incident Response Plan

### Severity Levels

| Level     | Definition                              | Response Time | Examples                                   |
| --------- | --------------------------------------- | ------------- | ------------------------------------------ |
| **SEV-1** | Active data breach, RCE, mass data loss | 1 hour        | SQLCipher key leak, Supabase RLS bypass    |
| **SEV-2** | Partial data exposure, auth bypass      | 4 hours       | Sync encryption flaw, OAuth misconfig      |
| **SEV-3** | Privacy violation (single user), DoS    | 24 hours      | Crash report leaks path, rate limit bypass |
| **SEV-4** | Minor info leak, no user impact         | 1 week        | Version number in error message            |

### Response Process

1. **Detect**: Sentry alert, user report, security@ email, dependency scan
2. **Triage**: Assign severity, owner, communication channel
3. **Contain**: Revoke keys, disable feature flag, block IPs, rollback release
4. **Investigate**: Root cause, blast radius, evidence preservation
5. **Remediate**: Patch, test, deploy, verify
6. **Notify**: Users (if personal data affected), regulators (if required), public (if SEV-1/2)
7. **Postmortem**: Blameless, timeline, action items, share summary

### Communication Templates

- **User Notification** (email + in-app): "We detected [issue]. Your [data] was [not] affected. We've [fixed]. No action needed / Please [action]."
- **Regulator Notification** (GDPR Art. 33): Within 72h of awareness
- **Public Disclosure**: Blog post + GitHub Security Advisory (after fix deployed)

---

## Compliance Mapping

| Regulation      | Applicable?    | Key Requirements                               | Status     |
| --------------- | -------------- | ---------------------------------------------- | ---------- |
| GDPR (EU)       | Yes (EU users) | Lawful basis, DSR, DPIA, DPO, breach notice    | ✅ Design  |
| CCPA/CPRA (CA)  | Yes (CA users) | Opt-out sale, access/delete, no discrimination | ✅ Design  |
| LGPD (Brazil)   | Yes            | Similar to GDPR                                | ✅ Design  |
| PIPEDA (Canada) | Yes            | Consent, access, accountability                | ✅ Design  |
| HIPAA           | No             | Not a covered entity                           | N/A        |
| SOC 2           | Future         | Security, availability, confidentiality        | 📋 Planned |

### DPIA (Data Protection Impact Assessment)

- **Conducted**: Design phase
- **High Risk**: Local processing of sensitive images (passwords, medical, financial)
- **Mitigations**: Local-first, encryption, user control, no cloud by default
- **Review**: Annual or on major architecture change

---

## Security Testing

### Automated (CI)

| Test            | Tool                                  | Frequency |
| --------------- | ------------------------------------- | --------- |
| SAST (Rust)     | `cargo audit`, `cargo geiger`         | Every PR  |
| SAST (TS)       | `npm audit`, `eslint-plugin-security` | Every PR  |
| Dependency Scan | Dependabot, `cargo deny`              | Daily     |
| Secret Scan     | `gitleaks`, `trufflehog`              | Every PR  |
| Container Scan  | `trivy` (if Docker used)              | Weekly    |

> **Status:** `.github/workflows/ci.yml` runs frontend tests/lint/typecheck/build and Rust format/check/test gates. The additional security scans listed above have not been configured; the first workflow run is pending.

### Manual (Per Release)

| Test                | Scope                                      |
| ------------------- | ------------------------------------------ |
| Penetration Test    | Auth, sync, file handling, IPC             |
| Fuzzing             | Image parsers, search query, sync payloads |
| Privacy Audit       | Data flows, retention, user controls       |
| Threat Model Review | New features, architecture changes         |

### Bug Bounty

- Platform: GitHub Security Advisories (private)
- Scope: `phototextsearch.com`, `api.phototextsearch.com`, desktop apps, mobile apps
- Rewards: $100–$5000 based on severity
- Safe Harbor: No legal action for good-faith research

---

## Key Management

| Key                    | Purpose             | Rotation                    | Storage                |
| ---------------------- | ------------------- | --------------------------- | ---------------------- |
| SQLCipher Master       | Local DB encryption | Per device, user-controlled | OS Keychain/Keystore   |
| Supabase JWT Secret    | Auth tokens         | 90 days (Supabase managed)  | Supabase Vault         |
| Azure API Key          | Cloud OCR           | 90 days                     | Supabase Vault         |
| Tauri Updater Minisign | Update signatures   | Annual                      | Offline (YubiKey)      |
| Sparkle EdDSA          | macOS updates       | Annual                      | Offline (YubiKey)      |
| Android Upload Key     | Play Console        | Never (Google manages)      | Google Play            |
| iOS Distribution Cert  | App Store           | Annual                      | Apple Developer Portal |

### Emergency Rotation

- Documented runbook for each key type
- Tested quarterly
- Max 4 hours to rotate all critical keys

---

## Audit Log (Security Events)

| Event                                         | Logged                   | Retention |
| --------------------------------------------- | ------------------------ | --------- |
| Auth: login, logout, MFA, password change     | Supabase (Auth logs)     | 1 year    |
| Sync: device pair, unpair, conflict           | PowerSync + custom table | 1 year    |
| Cloud OCR: request, credit deduction          | Edge Function logs       | 2 years   |
| Settings: encryption toggle, retention change | Local DB + sync          | 1 year    |
| Data Export/Delete                            | Audit table              | 2 years   |
| Failed Auth (brute force)                     | Supabase + WAF           | 90 days   |

---

## Vendor Security

| Vendor            | Data Shared                        | DPA/BAA    | Certifications                |
| ----------------- | ---------------------------------- | ---------- | ----------------------------- |
| Supabase          | Auth, DB, Storage, Edge Functions  | DPA signed | SOC 2 Type II, ISO 27001      |
| Azure (Microsoft) | Images (Cloud OCR only, transient) | DPA signed | SOC 1/2/3, ISO 27001, FedRAMP |
| GitHub            | Source code, releases, issues      | Standard   | SOC 2 Type II                 |
| Sentry            | Crash reports (scrubbed)           | DPA signed | SOC 2 Type II                 |
| Plausible         | Anonymous page views               | DPA signed | GDPR-compliant, no cookies    |

---

## Security Checklist (Per Release)

- [ ] `cargo audit` passes (0 HIGH/CRITICAL)
- [ ] `npm audit` passes (0 HIGH/CRITICAL)
- [ ] `gitleaks` scan clean
- [ ] Dependabot alerts resolved
- [ ] Tauri capabilities minimal
- [ ] Code signing verified on all platforms
- [ ] Update signatures verified
- [ ] Privacy settings default to restrictive
- [ ] Crash reports scrubbed (test with sample)
- [ ] Telemetry opt-in confirmed
- [ ] DPIA reviewed for new features
- [ ] Incident response contacts current

---

## Implementation Status

| Area                                                         | Implemented | Planned / Deferred                  |
| ------------------------------------------------------------ | ----------- | ----------------------------------- |
| Local-first (images stay on device)                          | ✅ Yes      | —                                   |
| On-device OCR                                                | ✅ Yes      | —                                   |
| SQLCipher at-rest encryption                                 | 🟡 Opt-in   | `--features encrypted` (bundled-sqlcipher-vendored-openssl); default builds plaintext; passphrase prompt missing |
| Capabilities (`core`, `opener`, `dialog`, `deep-link`, scoped fs appdata) | ✅ Yes      | shell:allow-execute removed       |
| CSP                                                          | ✅ Yes      | strict `csp` + `devCsp` in `tauri.conf.json` |
| CI / dependency audits                                       | ✅ Yes      | `ci.yml`, `security.yml` (Dependabot added) |
| Code signing / notarization                                  | —           | Planned (signing-secret gated in release.yml) |
| Tauri Updater                                                | 🟡 Partial  | `plugins.updater` configured; `pubkey` empty |
| Sync / RLS / Supabase                                        | —           | Not implemented (deferred boundary) |
| Cloud OCR (Azure)                                            | 🟡 Behind config | `ocr/cloud.rs` opt-in fallback (`cloud_ocr_enabled` + endpoint) |

---

## Related Documents

| Topic                              | File                       |
| ---------------------------------- | -------------------------- |
| Sync design (PowerSync + Supabase) | `./sync.md`                |
| Billing & entitlements             | `./billing-plan.md`        |
| Legal & compliance launch          | `./legal-plan.md`          |
| Database schema & migrations       | `./database-plan.md`       |
| Threat model context               | `./architecture.md`        |
| Week-by-week delivery              | `./implementation-plan.md` |
