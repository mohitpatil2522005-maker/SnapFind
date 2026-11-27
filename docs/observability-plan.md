---
title: Observability Plan — Metrics, Logs, Crashes
description: Privacy-preserving telemetry, event catalogue, logging policy, scrubbing, alerts, and Sentry/Plausible integration (opt-in only).
status: partial
last_updated: 2026-11-21
tags: [observability, telemetry, sentry, logging, metrics]
---

## Table of contents

- [1. Principles](#1-principles)
- [2. Stack](#2-stack)
- [3. Event catalogue (opt-in only)](#3-event-catalogue-opt-in-only)
- [4. Metrics & targets](#4-metrics--targets)
- [5. Logging policy](#5-logging-policy)
- [6. Scrubbing & consent](#6-scrubbing--consent)
- [7. Alerts](#7-alerts)
- [8. Test checklist](#8-test-checklist)
- [9. Status](#9-status)
- [10. Related documents](#10-related-documents)

---

# Observability Plan — Metrics, Logs, Crashes (Privacy-Preserving)

> **Purpose**: make production behavior visible without violating the
> local-first promise. Telemetry is **opt-in only**; no paths, filenames, OCR
> text, or queries ever leave the device. Security rules are in
> `security-plan.md`; release health is in `deployment-plan.md`.

---

## 1. Principles

1. **Local-first telemetry**: default off; explicit opt-in in Privacy settings.
2. **No content, only counters**: never record text, paths, folder names, hashes.
3. **No fingerprinting**: no device IDs in analytics; install-scoped random ID only.
4. **Scrub before send**: Sentry events strip paths, filenames, and text fields.
5. **User-visible settings**: telemetry and crash reports are independent toggles.

---

## 2. Stack

| Concern             | Tool                                 | Notes                                 |
| ------------------- | ------------------------------------ | ------------------------------------- |
| Crash + performance | Sentry (desktop + mobile)            | scrubbed events; release/version tags |
| Product analytics   | Plausible (or self-hosted)           | cookieless, no PII                    |
| Local logs          | `tracing` + `tracing-subscriber`     | file in app data dir, rotation        |
| Release dashboard   | Grafana + Prometheus (post-launch)   | from `deployment-plan.md`             |
| Health endpoint     | app-side `sync_status` / `get_stats` | no network service in MVP             |

> **Status:** `tracing` logging is used in the Rust OCR orchestrator and `telemetry_enabled` / `crash_reporting_enabled` settings are defined in `002_tags.sql`, but Plausible/Sentry SDKs are not wired and no Grafana dashboard exists.

---

## 3. Event catalogue (opt-in only)

| Event                              | Properties                                 | Allowed?                   |
| ---------------------------------- | ------------------------------------------ | -------------------------- |
| `app_started`                      | platform, version, locale                  | ✅                         |
| `onboarding_step_completed`        | step, duration_ms                          | ✅                         |
| `folder_added`                     | count only                                 | ✅ (no path)               |
| `import_completed`                 | found/added/duplicates/failed, duration_ms | ✅                         |
| `ocr_batch_completed`              | engine, image_count, avg_confidence        | ✅ (no text)               |
| `search_performed`                 | latency_ms, result_count, filter_count     | ✅ (no query)              |
| `result_opened`                    | position, latency_ms                       | ✅                         |
| `sync_completed`                   | changes_pushed/pulled, duration_ms         | ✅                         |
| `error_occurred`                   | stable error code only                     | ✅ (no message with paths) |
| anything containing text/path/hash | —                                          | ❌ never                   |

Implementation: `src/lib/telemetry.ts` (frontend) and `tracing` macros
(Rust). A shared allow-list of event names prevents accidental additions.

> **Status:** `src/lib/telemetry.ts` not implemented; allow-list not enforced in code.

---

## 4. Metrics & targets

| Metric                          | Target                 | Source                           |
| ------------------------------- | ---------------------- | -------------------------------- |
| Search latency p95 (10K images) | <100 ms                | client timing                    |
| OCR throughput                  | 500 images <10 min     | queue events                     |
| Activation (≥5 images imported) | 40%                    | onboarding events                |
| Searches/user/day               | 3                      | search events                    |
| Successful search rate          | ≥80%                   | result_opened / search_performed |
| 7-day retention                 | ≥40% beta, ≥25% launch | app_started                      |
| Crash-free sessions             | >99.5%                 | Sentry                           |
| Sync 1K changes                 | <5 s                   | sync events                      |

Targets come from `design-plan.md` and `implementation-plan.md`.

---

## 5. Logging policy

| Level    | Use                                              | Shipped?               |
| -------- | ------------------------------------------------ | ---------------------- |
| `error!` | unrecoverable failure with error code            | Sentry (scrubbed)      |
| `warn!`  | retryable failure, OCR/engine error              | Sentry sample          |
| `info!`  | user-visible milestones (import, sync, OCR done) | local only             |
| `debug!` | SQL timings, queue details, conflicts            | local only; dev builds |

Log rotation: 5 MB × 3 files in app data dir; 7-day retention; never log
`full_text`, file paths, or thumbnails.

---

## 6. Scrubbing & consent

- Sentry `beforeSend` hook deletes `request.url` query strings, breadcrumbs
  with paths, and any field named `path`, `file_path`, `full_text`, `query`.
- Crash reports contain stack traces + version + platform only.
- Opting out stops all forwarding immediately; local logs remain local.
- A "Export diagnostics" button lets users inspect what would be sent.

> **Status:** Sentry scrubbing not wired; no network requests are made on fresh install with telemetry off (by design, since no SDK is integrated).

---

## 7. Alerts

| Alert                    | Threshold  | Route                                 |
| ------------------------ | ---------- | ------------------------------------- |
| Crash-free sessions <99% | 1h window  | on-call (Sentry)                      |
| Search p95 >200 ms       | 15 min     | engineering channel                   |
| Sync error rate >5%      | 15 min     | on-call                               |
| New dependency CVE       | on publish | security channel (`security-plan.md`) |

> **Status:** No alerting infrastructure or Sentry project is configured. CI exists at `.github/workflows/ci.yml`, but it is a build/check workflow, not production alerting.

---

## 8. Test checklist

- [ ] No network requests on fresh install with telemetry off
- [ ] Opt-in sends only allow-listed events (verify with network capture)
- [ ] Sentry payload contains no paths/text (scrubber unit test)
- [ ] Log files rotate and never contain OCR text
- [ ] Opt-out takes effect without restart
- [ ] Dashboard reflects seeded test events correctly

---

## 9. Status

| Item                                                     | State | Notes                     |
| -------------------------------------------------------- | ----- | ------------------------- |
| `tracing` logging in Rust                                | 🟡    | used in OCR orchestrator  |
| `telemetry_enabled` / `crash_reporting_enabled` settings | ✅    | defined in `002_tags.sql` |
| Plausible integration                                    | ⬜    | not wired                 |
| Sentry projects + scrubbing                              | ⬜    | planned in Week 8         |
| Grafana dashboard                                        | ⬜    | post-launch               |

Legend: ✅ present · 🟡 partial · ⬜ not started.

---

## 10. Related documents

| Topic                    | File                                              |
| ------------------------ | ------------------------------------------------- |
| Privacy rules            | `docs/security-plan.md`                           |
| Release health & on-call | `docs/deployment-plan.md`                         |
| Beta metrics             | `docs/design-plan.md`, `docs/research-summary.md` |
| Test strategy            | `docs/testing-plan.md`                            |
| Support metrics          | `docs/support-plan.md`                            |
