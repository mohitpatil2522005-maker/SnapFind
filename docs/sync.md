---
title: Sync Plan — PowerSync + Supabase
description: Optional, deferred sync of the encrypted index across devices via PowerSync and Supabase (not implemented; boundary-guarded).
status: planned
last_updated: 2026-11-27
tags: [sync, powersync, supabase, deferred]
---

> **Status: DEFERRED** — Device/index sync is boundary-guarded per `AGENTS.md` and is **not implemented**: there is no PowerSync client, sync command set, local `user_id` ownership or device pairing. The repository now has a `supabase/` directory and Supabase Auth/RLS/storage code for photo gallery sharing; that feature is separate and does not sync the local library. This document is design-only; keep checklist items unchecked until explicitly scoped.

## Table of contents

- [1. Goals & non-goals](#1-goals--non-goals)
- [2. Architecture](#2-architecture)
- [3. What is synced](#3-what-is-synced)
- [4. Buckets (PowerSync config)](#4-buckets-powersync-config)
- [5. Auth & device pairing](#5-auth--device-pairing)
- [6. Conflict resolution](#6-conflict-resolution)
- [7. Sync lifecycle](#7-sync-lifecycle)
- [8. Privacy & security controls](#8-privacy--security-controls)
- [9. Failure modes](#9-failure-modes)
- [10. Test plan](#10-test-plan)
- [11. Implementation status (snapshot)](#11-implementation-status-snapshot)
- [12. Related documents](#12-related-documents)

---

# Sync Plan — PowerSync + Supabase (Optional, Post-MVP)

> **Purpose**: define how an encrypted _index_ is synchronized across a user's
> devices without uploading original images. Product intent is in
> `design-plan.md`; the remote schema and bucket SQL are in `database-plan.md`;
> pairing cryptography is in `security-plan.md`.

---

## 1. Goals & non-goals

**Goals**

- Sync search metadata (image records, OCR text, tags, collections) across
  devices owned by one user.
- Work offline-first: every device has a full local copy and can search without
  network.
- Encrypt in transit and at rest; keep original image bytes on-device.
- Require explicit opt-in and user-controlled pairing.

**Non-goals**

- Syncing original images or camera rolls.
- Sharing libraries between different users (Pro "team search" is separate).
- Cloud OCR (different opt-in, different cost center — see `ocr.md`).
- Defining Stripe products/prices (billing work).

---

## 2. Architecture

```mermaid
flowchart LR
  subgraph Local["Device (local-first)"]
    UI["Legend-State stores"]
    RS["Rust sync adapter"]
    LDB[("SQLite mirror<br/>SQLCipher")]
  end
  subgraph Cloud["Supabase project"]
    AUTH["Supabase Auth<br/>JWT"]
    PG[("Postgres<br/>user-scoped tables + RLS")]
    STORAGE[("Storage: user-thumbnails<br/>private, ≤256 KB")]
  end
  PS["PowerSync service<br/>user_* buckets"]

  UI <--> RS
  RS <--> LDB
  RS -->|JWT| AUTH
  RS <-->|push / pull| PS
  PS <--> PG
  RS -->|thumbnails only| STORAGE
```

**Source of truth**: Supabase Postgres. **Offline authority**: the local
SQLite mirror; PowerSync queues writes and replays them on reconnect.

> **Status:** Not implemented — no Rust `commands/sync.rs`, no `src/lib/sync/`, no `use-sync.ts`.

---

## 3. What is synced

| Local table           | Remote table                     | Sync rule                                                                       |
| --------------------- | -------------------------------- | ------------------------------------------------------------------------------- |
| `images`              | `images`                         | `user_id = auth.uid() AND is_deleted = 0`; tombstones propagate as `is_deleted` |
| `ocr_results`         | `ocr_results`                    | one row per image; `full_text` is the searchable payload                        |
| `tags` / `image_tags` | same                             | union semantics on re-tag (see §6)                                              |
| `smart_collections`   | —                                | local only in MVP                                                               |
| thumbnails            | Storage bucket `user-thumbnails` | 256px, ≤256 KB, private                                                         |
| original images       | —                                | **never synced**                                                                |
| `settings`            | —                                | per-device, never synced                                                        |

---

## 4. Buckets (PowerSync config)

From `database-plan.md` — one bucket set per `user_id`:

```yaml
config:
  edition: 2
  buckets:
    user_images:
      query: |
        SELECT id, user_id, device_id, file_hash, file_path, thumbnail_path,
               width, height, mime_type, file_size, created_at, modified_at,
               imported_at, source, folder, metadata, is_deleted, deleted_at, updated_at
        FROM images
        WHERE user_id = $user_id AND is_deleted = FALSE
      params: [user_id]
      tables: [images]
    user_ocr_results:
      query: |
        SELECT image_id, user_id, engine, engine_version, full_text, blocks,
               languages, processed_at, processing_time_ms, confidence_avg,
               confidence_min, word_count, line_count, is_handwriting,
               is_structured, error
        FROM ocr_results WHERE user_id = $user_id
      params: [user_id]
      tables: [ocr_results]
    user_tags:
      query: |
        SELECT id, user_id, name, color, created_at FROM tags WHERE user_id = $user_id
      params: [user_id]
      tables: [tags]
    user_image_tags:
      query: |
        SELECT it.image_id, it.tag_id, it.applied_at
        FROM image_tags it JOIN tags t ON t.id = it.tag_id
        WHERE t.user_id = $user_id
      params: [user_id]
      tables: [image_tags]
```

All remote tables enforce `user_id = auth.uid()` via RLS. The sync service
authenticates with a user-scoped JWT — no cross-user reads are possible.

> **Status:** Bucket SQL is designed only; no local `user_id` column exists in `images` (current local migrations 001–012, `CURRENT_VERSION = 12`).

---

## 5. Auth & device pairing

```text
Desktop: Settings → Sync → Add Device → QR (ephemeral keypair + user_id)
  ↓
Mobile: scan QR → verify signature → exchange public keys
  ↓
Both: derive shared secret (X25519) → encrypt sync payloads
  ↓
Supabase Auth issues JWT (1h access / 30d refresh) → PowerSync session
```

- Auth providers: email/password, Google, Apple, magic link; MFA (TOTP)
  recommended for Plus.
- Pairing is user-controlled; a device can be unpaired from Settings.
- Sync payload encryption uses the derived shared secret in addition to TLS 1.3.

> **Status:** Pairing crypto and auth are designed only; not implemented.

---

## 6. Conflict resolution

| Entity                  | Strategy        | Rule                                                            |
| ----------------------- | --------------- | --------------------------------------------------------------- |
| `images`, `ocr_results` | Last-write-wins | compare `updated_at`; newer wins; ties broken by `device_id`    |
| `tags`                  | Union           | a tag added on either device survives; renames create a new tag |
| `image_tags`            | Union           | apply the most recent `applied_at` per pair                     |
| soft deletes            | Tombstone wins  | `is_deleted = 1` beats a concurrent edit; 30-day retention      |
| settings                | Not synced      | per-device by design                                            |

When LWW discards a local OCR result, keep the remote text but log the conflict
at `debug!` level; never surface raw text in telemetry.

---

## 7. Sync lifecycle

```mermaid
stateDiagram-v2
  [*] --> Disabled: user has not opted in
  Disabled --> Paired: opt-in + QR pairing + JWT
  Paired --> Syncing: sync_now() / automatic trigger
  Syncing --> Paired: success (last_synced_at updated)
  Syncing --> Offline: network/auth failure
  Offline --> Syncing: connectivity restored (queued writes replay)
  Paired --> Disabled: user turns sync off (local data retained)
```

- `sync_status` exposes `{ enabled, paired_devices, pending_writes,
last_synced_at, error }`.
- Wifi/always/manual modes are controlled by the `sync_mode` setting.
- Local-only mode (Privacy settings) disables all network paths, including sync.

---

## 8. Privacy & security controls

| Control              | Implementation                                                       |
| -------------------- | -------------------------------------------------------------------- |
| Opt-in only          | Sync disabled until the user pairs a device                          |
| Originals stay local | only index rows + thumbnails cross the boundary                      |
| Transport            | TLS 1.3 + WSS; JWT auth on every PowerSync request                   |
| At rest              | SQLCipher (AES-256) locally; SSE-AES256 in Storage                   |
| RLS                  | `user_id = auth.uid()` on all remote tables                          |
| No PII in telemetry  | sync counters only; no paths, filenames, or OCR text                 |
| Revocation           | unpair invalidates the shared secret; remote rows remain user-scoped |

See `security-plan.md` for key derivation, rotation, and incident response.

---

## 9. Failure modes

| Failure                  | Behavior                                      | User-visible signal                 |
| ------------------------ | --------------------------------------------- | ----------------------------------- |
| JWT expired              | Refresh; if refresh fails, pause sync         | "Sign in again to continue syncing" |
| Network offline          | Queue writes locally; search keeps working    | "Offline — N changes pending"       |
| Bucket query error       | Retry with backoff; alert on repeated failure | "Sync temporarily unavailable"      |
| Thumbnail upload >256 KB | Skip upload; index still syncs                | no blocking error                   |
| Concurrent edit conflict | LWW / union per §6                            | none (resolved silently)            |
| Schema version mismatch  | Block sync until app update                   | "Update required to sync"           |

---

## 10. Test plan

- [ ] Fresh DB → migrate 001→003 → enable sync → assert all four buckets hydrate.
- [ ] Two devices, divergent edits → assert LWW/union outcomes per §6.
- [ ] Offline writes → reconnect → assert replay exactly once (idempotency).
- [ ] RLS test: user B cannot read user A's rows via direct Supabase queries.
- [ ] Network monitor: assert no original image bytes are uploaded.
- [ ] Load test: 1,000 changes sync in <5 s (implementation-plan Week 8 target).

---

## 11. Implementation status (snapshot)

| Component                       | State       | Notes                                |
| ------------------------------- | ----------- | ------------------------------------ |
| Remote schema + RLS SQL         | 📐 designed | `database-plan.md` §Supabase Schema  |
| PowerSync bucket config         | 📐 designed | `database-plan.md` §PowerSync Config |
| Device pairing crypto           | 📐 designed | `security-plan.md` §Device Pairing   |
| Rust `commands/sync.rs`         | ⬜          | not created yet                      |
| `src/lib/sync/` + `use-sync.ts` | ⬜          | not implemented                      |
| End-to-end two-device test      | ⬜          | not run                              |

Legend: ✅ implemented · 🟡 partial · 📐 designed only · ⬜ not started.

---

## 12. Related documents

| Topic                                 | File                          |
| ------------------------------------- | ----------------------------- |
| System context & sync flow            | `docs/architecture.md`        |
| Supabase schema & bucket SQL          | `docs/database-plan.md`       |
| Threat model, pairing, key management | `docs/security-plan.md`       |
| Week 7 delivery tasks                 | `docs/implementation-plan.md` |
| Sync test cases                       | `docs/testing-plan.md`        |
| Release & rollout                     | `docs/deployment-plan.md`     |
| Billing boundary                      | `docs/billing-plan.md`        |
