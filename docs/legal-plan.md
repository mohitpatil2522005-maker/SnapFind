---
title: Legal & Compliance Launch Plan
description: Privacy policy, terms of service, compliance mapping, store disclosures, and launch gates (pre-release design).
status: planned
last_updated: 2026-11-21
tags: [legal, compliance, gdpr, ccpa, privacy, launch]
---

## Table of contents

- [1. Required artifacts](#1-required-artifacts)
- [2. Privacy policy outline](#2-privacy-policy-outline)
- [3. Compliance mapping](#3-compliance-mapping)
- [4. Store disclosures](#4-store-disclosures)
- [5. Launch gates](#5-launch-gates)
- [6. Status](#6-status)
- [7. Related documents](#7-related-documents)

---

# Legal & Compliance Launch Plan

> **Purpose**: checklist of legal artifacts and compliance posture required
> before public release. Week 12 launch prep in `implementation-plan.md`;
> threat model and DPIA triggers in `security-plan.md`; retention rules in
> `database-plan.md`.

---

## 1. Required artifacts

| Artifact | Owner | Status | Notes |
|----------|-------|--------|-------|
| Privacy Policy | Product + counsel | 📐 Draft in `docs/PRIVACY.md` | counsel review + stable-URL publication pending |
| Terms of Service | Counsel | 📐 Draft in `docs/TERMS.md` | counsel review + publication pending |
| Cookie policy | Product | ⬜ | website only; app uses no cookies |
| App Store privacy nutrition labels | Release owner | ⬜ | see `deployment-plan.md` |
| Play Data Safety form | Release owner | ⬜ | "no data collected" by default |
| DPIA | Security owner | ⬜ | see `security-plan.md` §DPIA |
| Subprocessor list | Product | 📐 In `docs/PRIVACY.md` §6 (draft) | actuals: Supabase, Jina, Razorpay; Azure only via the user's own endpoint |

---

## 2. Privacy policy outline

1. **What we collect**: account email (only if sync enabled), tier status,
   opt-in telemetry counters. Never OCR text, filenames, paths, or originals.
2. **What stays local**: images, extracted text, thumbnails, settings.
3. **Optional processing**: cloud OCR (image temporarily in Storage, deleted
   after processing), sync (index + thumbnails, encrypted).
4. **Retention**: soft-deleted images 30 days; cloud OCR objects deleted
   immediately; sync metadata until account deletion.
5. **User rights**: access, export, correction, deletion; in-app reset index.
6. **Children**: not directed at under-13s; no known collection from children.
7. **Jurisdictions**: GDPR (EU), DPDP Act (India), CCPA (California) as applicable.
8. **Contact**: privacy@phototextsearch.com.

---

## 3. Compliance mapping

| Requirement | Implementation |
|-------------|----------------|
| GDPR data minimization | local-first; no content collection |
| GDPR right to erasure | account deletion + in-app index reset |
| GDPR portability | JSONL export (`database-plan.md` §Backup & Restore) |
| DPDP consent | explicit opt-in for sync/cloud OCR/telemetry |
| CCPA | no sale of personal information |
| COPPA / children | 13+ rating; no child-directed design |
| PCI DSS | cards handled by Stripe; never touch card data |

---

## 4. Store disclosures

| Store | Disclosure |
|-------|------------|
| App Store | Data Used to Track You: None; Data Linked to You: Identifiers, Usage Data (only if sync/telemetry on) |
| Play Store | Data Safety: no data collected by default; optional encrypted sync is user-controlled |
| Microsoft Store | Privacy statement URL, local processing description |

Exact labels are in `deployment-plan.md` §Launch Checklist.

> **Status:** No store submissions exist yet; deployment and store assets are planned.

---

## 5. Launch gates

- [ ] Privacy Policy and ToS published at stable URLs
- [ ] Store privacy labels match actual behavior (verify with network capture)
- [ ] DPIA completed and signed off
- [ ] Subprocessor list published
- [ ] Consent strings reviewed for en/hi (`i18n-plan.md`)
- [ ] Account deletion tested end-to-end (including remote rows)
- [ ] No secrets or certificates in the repository
- [ ] Legal review of pricing/marketing claims (`ad-copy.md`)

---

## 6. Status

| Item | State | Notes |
|------|-------|-------|
| Privacy-first architecture | ✅ | by design; see `security-plan.md` |
| Privacy Policy / ToS | 📐 | drafts in `docs/PRIVACY.md` / `docs/TERMS.md`; counsel review + publication pending |
| DPIA | 📐 structure in `security-plan.md` | not completed |
| Store disclosures | 📐 checklist in `deployment-plan.md` | not submitted |
| Subprocessor list | 📐 | listed in draft Privacy Policy §6; publication pending |

Legend: ✅ present · 📐 designed only · ⬜ not started.

---

## 7. Related documents

| Topic | File |
|-------|------|
| Threat model, DPIA, encryption | `docs/security-plan.md` |
| Store submission details | `docs/deployment-plan.md` |
| Retention & export | `docs/database-plan.md` |
| Pricing claims | `docs/billing-plan.md`, `docs/ad-copy.md` |
| Localized consent copy | `docs/i18n-plan.md` |
