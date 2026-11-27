---
title: Support & FAQ Operations Plan
description: Support principles, issue taxonomy, FAQ, in-app help routing, diagnostics, metrics, and test checklist.
status: planned
last_updated: 2026-11-27
tags: [support, faq, diagnostics, SLA]
---

> **Draft; not a published FAQ.** Verify every answer against `plan.md` and current UI before publishing. Billing, device sync, Azure cloud OCR and mobile are deferred; local SQLite is plaintext; Jina ranking and Supabase gallery sharing are optional network features.

## Table of contents

- [1. Support principles](#1-support-principles)
- [2. Issue taxonomy](#2-issue-taxonomy)
- [3. First-response macro (privacy-safe)](#3-first-response-macro-privacy-safe)
- [4. FAQ (launch set)](#4-faq-launch-set)
- [5. In-app help routing](#5-in-app-help-routing)
- [6. Diagnostics bundle](#6-diagnostics-bundle)
- [7. Metrics](#7-metrics)
- [8. Test checklist](#8-test-checklist)
- [9. Status](#9-status)
- [10. Related documents](#10-related-documents)

---

# Support & FAQ Operations Plan

> **Purpose**: define how users get unstuck without exposing their private
> library. Launch checklist items (support email, Discord, FAQ) live in
> `implementation-plan.md` Week 12; privacy boundaries are in
> `security-plan.md`.

---

## 1. Support principles

1. **Never ask for image text, paths, or database dumps** by default.
2. **Diagnostics are opt-in**: seeded, scrubbed logs only.
3. **Self-serve first**: in-app help links to the FAQ before contact.
4. **One owner per ticket**; critical bugs escalate immediately.

Channels: in-app Help → FAQ, `support@phototextsearch.com`, Discord community,
GitHub Issues (public bugs, no user data).

---

## 2. Issue taxonomy

| Label      | Meaning                                 | SLA                              |
| ---------- | --------------------------------------- | -------------------------------- |
| `critical` | Crash, data loss, sync corruption       | acknowledge 1 h, fix/hotfix 24 h |
| `high`     | Core feature broken (search/OCR/import) | acknowledge 4 h                  |
| `medium`   | Degraded behavior with workaround       | next release                     |
| `low`      | Cosmetic / feature request              | backlog                          |
| `question` | How-to / billing / privacy              | 1 business day                   |

Escalation path: support → triage owner → engineering on-call
(`deployment-plan.md` §On-Call Rotation).

> **Status:** On-call rotation and ticket tracker are not configured yet.

---

## 3. First-response macro (privacy-safe)

```text
Thanks for reporting this. To protect your privacy, please do NOT send
screenshots containing your images or OCR text.

Please reply with:
1. App version + OS version
2. Roughly how many images were indexed
3. Whether the issue happens with sync on or off
4. (Optional) diagnostics exported from Settings → Advanced → Export diagnostics

We'll take it from there.
```

---

## 4. FAQ (launch set)

| Question                        | Answer summary                                                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Does SnapFind upload my images? | Local OCR/indexing stays on-device. Opt-in Jina ranking can send OCR text and/or image previews; Supabase sharing uploads photos you select. |
| Where is the index stored?      | In the local app-data SQLite DB; it is not SQLCipher-encrypted today.                                                                        |
| Why can't I find a word?        | Check OCR status and filters; re-run OCR on that image if needed.                                                                            |
| Free tier limit?                | Not enforced; billing and entitlements are deferred.                                                                                         |
| How do I sync two devices?      | Device sync is not available.                                                                                                                |
| Can I use it offline?           | Local indexing and lexical search work offline; remote Jina ranking and gallery sharing require network access.                              |
| Hindi text?                     | UI catalogs include Hindi; OCR language support depends on the installed OCR engine/platform.                                                |
| How do I delete everything?     | Use the controls currently available in Settings; verify exact deletion behavior before support guidance.                                    |
| Is handwriting supported?       | No product tier or handwriting guarantee is implemented.                                                                                     |
| What happens to deleted images? | Verify current soft-delete and file-retention behavior; no 30-day purge guarantee is implemented.                                            |

Keep the canonical FAQ in the docs site; this table is the source list.

> **Status:** FAQ content is defined here but not yet published in-app or on a docs site.

---

## 5. In-app help routing

| Screen             | Help link target                          |
| ------------------ | ----------------------------------------- |
| Onboarding privacy | `security-plan.md` summary + FAQ "upload" |
| Search empty state | FAQ "why can't I find a word"             |
| OCR queue failed   | FAQ "confidence threshold" + retry button |
| Sync error         | FAQ "sync two devices" + `sync.md`        |
| Settings → Account | billing FAQ + support email               |

> **Status:** In-app Help links not implemented yet.

---

## 6. Diagnostics bundle

- User-triggered only: Settings → Advanced → Export diagnostics.
- Contents: app/OS version, locale, settings keys (values redacted), scrubbed
  log tail (5 MB), queue counters, DB schema version.
- Excludes: file paths, filenames, hashes, OCR text, thumbnails, JWTs.
- Bundle is plain JSON + log text; user chooses where to send it.

> **Status:** Diagnostics export not implemented yet (planned for Privacy/Advanced settings).

---

## 7. Metrics

| Metric                | Target                                          |
| --------------------- | ----------------------------------------------- |
| First response time   | <4 h business hours (deployment-plan target)    |
| Critical acknowledged | <1 h                                            |
| FAQ deflection        | ≥50% of "how-to" tickets resolved without reply |
| Reopen rate           | <10%                                            |
| CSAT (optional)       | ≥4/5                                            |

---

## 8. Test checklist

- [ ] Support email + Discord links work from the in-app Help menu
- [ ] FAQ covers the top 10 questions from beta feedback
- [ ] Diagnostics export contains no paths/text (inspection test)
- [ ] Every ticket label has an owner and SLA in the tracker
- [ ] Escalation contact rotation documented for on-call

---

## 9. Status

| Item                    | State           | Notes                                       |
| ----------------------- | --------------- | ------------------------------------------- |
| FAQ content             | 📐 defined here | not published                               |
| Support email / Discord | ⬜              | launch checklist (`implementation-plan.md`) |
| In-app Help links       | ⬜              | not implemented                             |
| Diagnostics export      | ⬜              | planned for Privacy/Advanced settings       |
| Ticket tracker labels   | ⬜              | not configured                              |

Legend: 📐 designed only · ⬜ not started.

---

## 10. Related documents

| Topic            | File                                    |
| ---------------- | --------------------------------------- |
| Launch checklist | `docs/implementation-plan.md` (Week 12) |
| Privacy rules    | `docs/security-plan.md`                 |
| On-call rotation | `docs/deployment-plan.md`               |
| Metrics/alerts   | `docs/observability-plan.md`            |
| Onboarding copy  | `docs/onboarding-plan.md`               |
| Sync errors      | `docs/sync.md`                          |
