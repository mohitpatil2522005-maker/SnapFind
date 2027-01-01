---
title: "PhotoText Search — Documentation Index"
description: "Index hub for the PhotoText Search (SnapFind) project documentation"
status: reference
last_updated: 2026-12-30
tags: [index, documentation, project]
---

# PhotoText Search — Project Documentation Index

## Overview

**Product**: PhotoText Search (aka SnapFind)

**Tagline**: Find text inside your local image library.

**Current scope**: Desktop-first local indexing and OCR. Optional Jina AI ranking and Supabase photo-gallery sharing are network features; neither is device sync. See [`plan.md`](./plan.md) for source-backed status and current scope.

## Table of contents

- [Documentation Structure](#documentation-structure)
- [Quick Reference](#quick-reference)
- [Current implementation order](#current-implementation-order)
- [Intended Differentiators](#intended-differentiators-not-a-complete-shipped-feature-claim)
- [Validation Gates](#validation-gates)
- [Risks & Mitigations](#risks-mitigations)
- [Team Roles (Suggested)](#team-roles-suggested)
- [Budget Estimate (Year 1)](#budget-estimate-year-1)
- [Next Steps](#next-steps)
- [Contact & Links](#contact-links)

---

## Documentation Structure

| File                                | Purpose                                                                                                           | Audience                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `design-plan.md`                    | Product definition, architecture, data model, search logic, business model, validation gates, risks               | Product, Engineering, Leadership |
| `implementation-plan.md`            | Historical 12-week roadmap; not current execution authority                                                       | Engineering, Project Management  |
| `database-plan.md`                  | Historical v3 schema/design baseline and deferred PowerSync proposals                                             | Backend, Database Engineers      |
| `testing-plan.md`                   | Unit/integration/E2E/performance/a11y/visual strategy, CI/CD gates, test data                                     | QA, Engineering                  |
| `deployment-plan.md`                | Build pipelines, distribution channels, code signing, versioning, launch checklists                               | DevOps, Release Engineering      |
| `security-plan.md`                  | Threat model, encryption, auth, privacy controls, compliance, incident response                                   | Security, Legal, Engineering     |
| `ad-copy.md`                        | Headlines, value props, pricing, objection handling, launch assets                                                | Marketing, Sales                 |
| `research-summary.md`               | Idea-refine session output: competitors, validation, 12-week plan, risks, name ideas                              | All (reference)                  |
| `architecture.md`                   | System context, process boundaries, module map, data flows, IPC contract, ADRs                                    | Engineering, Architecture        |
| `database.md`                       | Implementation quick reference for the local SQLite/FTS5 layer                                                    | Backend                          |
| `ocr.md`                            | Engine matrix, pipeline, normalized blocks, queue states, accuracy targets                                        | Backend, ML                      |
| `sync.md`                           | PowerSync buckets, pairing, conflict resolution, failure modes                                                    | Backend, Security                |
| `search-subsystem.md`               | Search engine contract, integration steps, ranking & pagination                                                   | Backend, Frontend                |
| `semantic-search-jina.md`           | Opt-in Jina embeddings + reranker hybrid ranking (RRF), data model, IPC, failure modes                            | Backend, Frontend                |
| `photo-management.md`               | Upload, search modes (text/file name/visual), paged gallery, copy-to-folder with confirmation, search history     | Backend, Frontend, QA            |
| `qr-sharing-integration.md`         | Local P2P QR transfer architecture (AlterSend sidecar, Hyperswarm, Noise, Protomux)                             | Backend, Frontend, QA            |
| `photographer-sharing-plan.md`      | Phase-wise detailed implementation plan for photographer sharing, client proofing, RAW/HEIC, Face-to-Gallery, LAN | Product, Engineering, Photographers |
| `face-search.md`                    | Local SCRFD + ArcFace face search: detection/descriptor pipeline, People clustering, IPC, privacy model             | Backend, Frontend, QA            |
| `visual-groups-and-image-search.md` | Image-as-query search, SnapFind-only photo groups (schema 005, clustering), header theme/Settings split           | Backend, Frontend, Design        |
| `contributing.md`                   | Dev setup, conventions, branching/commits/PR review checklist                                                     | All contributors                 |
| `onboarding-plan.md`                | First-run flow, platform permissions, activation metrics                                                          | Product, Frontend, Mobile        |
| `first-run-auth-and-model-setup-plan.md` | Launch sign-in gate, local-only fallback, first-run model popup, Jina under Advanced                         | Product, Frontend, QA            |
| `feature-screenshot-suggestions.md` | Engineering spec: screenshot/image-save interception, background analysis, three-suggestion name-before-save flow | Product, Frontend, Design        |
| `accessibility-plan.md`             | WCAG 2.2 AA, keyboard contract, screen-reader matrix, CI gate                                                     | Design, Frontend, QA             |
| `i18n-plan.md`                      | Locales, Intl formatting, OCR language mapping, translation workflow                                              | Product, Frontend                |
| `observability-plan.md`             | Opt-in telemetry, metrics, logs, Sentry scrubbing, alerts                                                         | Engineering, Ops                 |
| `support-plan.md`                   | FAQ, ticket taxonomy/SLAs, diagnostics bundle, escalation                                                         | Support, Product                 |
| `billing-plan.md`                   | Tiers, Stripe products/webhooks, entitlements, upgrade UX (design only)                                           | Product, Legal, Backend          |
| `legal-plan.md`                     | Privacy policy outline, compliance mapping, store disclosures, launch gates                                       | Legal, Product, Release          |
| `implementation-status.md`          | Code-vs-docs audit (updated 2026-12-30): every plan in this folder checked against code, what shipped in response, what stays blocked   | All                              |
| `PRIVACY.md` / `TERMS.md`           | Draft privacy policy + terms from the real architecture (counsel review pending)                                  | Legal, Product, Release          |

---

## Quick Reference

### Tech Stack

| Layer          | Current implementation / status                                              |
| -------------- | ---------------------------------------------------------------------------- |
| Framework      | Tauri 2 (React 19 + TypeScript + Rust 2024)                                  |
| UI / state     | Tailwind CSS v4, Radix UI, Legend-State                                      |
| Local DB       | Bundled SQLite + FTS5; plaintext by default, SQLCipher opt-in via `--features encrypted` |
| Text/visual AI | Local CLIP/EmbeddingGemma (webview ONNX, opt-in) + optional Jina cloud embeddings/reranking |
| Photo sharing  | Supabase-backed gallery/share flow; separate from library/device sync        |
| Device sync    | Approved roadmap work; no PowerSync client/protocol is implemented           |
| On-device OCR  | `tauri-plugin-device-ai-apis`; Linux uses a Tesseract binary adapter         |
| Cloud OCR      | Azure path is behind-config (`cloud_ocr_enabled` + endpoint); needs user's endpoint |
| Telemetry      | Local opt-in telemetry/crash capture; no Sentry/Plausible uplink wired yet   |
| Release        | `.github/workflows/ci.yml` gates tests; `release.yml` builds tagged Windows NSIS + Android APK (signing-secret gated); updater plugin registered with endpoint but `pubkey` empty |

### Platforms & Distribution (proposal; not configured/released)

The following formats/channels are historical targets, not current release availability. There is no code-signing pipeline; the updater plugin is configured but `pubkey` is empty so signed updates do not work yet.

| Platform | Format               | Channel                            | Update                  |
| -------- | -------------------- | ---------------------------------- | ----------------------- |
| Windows  | MSIX + .exe          | GitHub Releases, Winget, Scoop     | Tauri Updater           |
| macOS    | DMG (notarized)      | GitHub Releases, Homebrew          | Tauri Updater + Sparkle |
| Linux    | AppImage, .deb, .rpm | GitHub Releases, Flathub, AUR      | Tauri Updater           |
| iOS      | .ipa                 | TestFlight → App Store             | App Store               |
| Android  | .aab                 | Play Console Internal → Play Store | Play Store              |

### Pricing (INR, proposal only)

No hard paywall; Razorpay soft Free-tier limit (1,000 images) is implemented, live payments blocked on owner-set Razorpay secrets.

| Tier          | Monthly | Yearly | Key Limits                                    |
| ------------- | ------- | ------ | --------------------------------------------- |
| Free          | ₹0      | —      | 1,000 images, 1 device, English OCR           |
| Personal Plus | ₹299    | ₹2,499 | Unlimited, sync, Hindi + 5 langs, handwriting |
| Professional  | ₹899    | —      | Team, shared folders, invoice extraction, API |

### Success Metrics (MVP)

| Metric                        | Target     |
| ----------------------------- | ---------- |
| Activation (import ≥5 images) | 40%        |
| 7-day retention               | 25%        |
| Searches/user/day             | 3          |
| Free → Paid conversion        | 5%         |
| Crash-free sessions           | >99.5%     |
| Search latency (10K images)   | <100ms p95 |

---

## Current implementation order

The historical week-based roadmap in [`implementation-plan.md`](./implementation-plan.md) has been superseded. Use [`plan.md`](./plan.md) for the source-backed feature inventory, actual verification status and current desktop-first priorities. Mobile, device sync, billing and Azure cloud OCR are deferred; optional Jina ranking and Supabase gallery sharing are separate implemented network features.

## Intended Differentiators (not a complete shipped-feature claim)

These are product-positioning ideas. Cross-device sync and full-offline/zero-upload guarantees are not true of every enabled mode; see the privacy boundary in [`plan.md`](./plan.md).

| Feature                                | Google Photos | Apple Live Text | TextSniper   | **PhotoText Search**               |
| -------------------------------------- | ------------- | --------------- | ------------ | ---------------------------------- |
| Local folder indexing                  | ❌            | ❌              | ❌           | ✅                                 |
| Cross-device (Win+Android, Mac+iPhone) | ✅*           | ❌              | ❌           | Deferred                           |
| 100% offline                           | ❌            | ✅              | ✅           | Local OCR; optional cloud features |
| Zero image uploads                     | ❌            | ❌              | ✅           | Only when remote features are off  |
| Highlighted text in results            | ❌            | ❌              | ❌           | ✅                                 |
| Date + folder filters                  | Limited       | ❌              | ❌           | ✅                                 |
| Duplicate detection                    | ❌            | ❌              | ❌           | ✅                                 |
| Screenshot-heavy workflows             | Weak          | Weak            | Capture only | ✅ Native                          |

*Requires cloud backup enabled

---

## Validation Gates

| Gate               | Timing  | Criteria                                                 |
| ------------------ | ------- | -------------------------------------------------------- |
| 15 User Interviews | Week 2  | ≥10 describe specific search failure; ≥8 willing to test |
| Desktop Alpha      | Week 4  | 5 users, 1K+ images, ≥3 searches/day, <5% crash rate     |
| Closed Beta        | Week 10 | 20 users, 7-day retention ≥40%, search success ≥80%      |
| Paid Beta          | Week 11 | 10% conversion, NPS ≥40, <2% refund rate                 |

---

## Risks & Mitigations

| Risk                              | Likelihood     | Mitigation                                                        |
| --------------------------------- | -------------- | ----------------------------------------------------------------- |
| "Google Photos already does this" | High           | Demo cross-device + local folders + privacy + highlighted results |
| Indexing too slow                 | Medium         | Incremental, screenshots-first, native OCR, pause/resume          |
| Search inaccurate                 | Medium         | Confidence scoring, exact-match-first, feedback loop              |
| Tauri mobile unstable             | Medium         | Prototype Week 0; fallback: Electron + Capacitor                  |
| Cloud sync expensive              | Low (post-MVP) | Sync index only, manual pairing, encrypted thumbnails             |

---

## Team Roles (Suggested)

| Role                    | Responsibilities                                             |
| ----------------------- | ------------------------------------------------------------ |
| **Founder/PM**          | Vision, prioritization, user interviews, launch coordination |
| **Rust Engineer (2)**   | Tauri backend, OCR orchestration, SQLite, performance        |
| **React Engineer (2)**  | UI components, state, search UX, mobile responsiveness       |
| **Mobile Engineer (1)** | Android/iOS specifics, permissions, background tasks         |
| **DevOps/Backend (1)**  | Supabase, PowerSync, CI/CD, code signing, monitoring         |
| **Designer (0.5)**      | UI polish, onboarding, icons, screenshots                    |
| **QA (0.5)**            | Test plans, automation, beta coordination                    |

---

## Budget Estimate (Year 1)

| Item                        | Monthly   | Annual      |
| --------------------------- | --------- | ----------- |
| Supabase Pro                | $25       | $300        |
| PowerSync Cloud             | $49       | $588        |
| Azure AI Vision (post-free) | ~$20      | $240        |
| Sentry Team                 | $26       | $312        |
| Plausible Analytics         | $9        | $108        |
| Apple Developer             | —         | $99         |
| Google Play                 | —         | $25         |
| Code Signing Certs          | —         | ~$400       |
| **Total**                   | **~$129** | **~$2,072** |

---

## Next Steps

1. **Week 0**: Run all Phase 0 prototypes (Tauri mobile, OCR plugin, SQLite benchmark)
2. **Decision Point**: Confirm Tauri 2.0 mobile stability; if blocked → pivot to Electron + Capacitor
3. **Week 1**: Begin Phase 1 implementation with image import + grid
4. **Ongoing**: Weekly sync, bi-weekly beta releases, monthly metrics review

---

## Contact & Links

- **Repo**: `github.com/yourorg/phototext-search` (private until launch)
- **Issue Tracker**: GitHub Issues (Security: `security@phototextsearch.com`)
- **CI/CD**: GitHub Actions (planned; workflows not yet added)
- **Monitoring**: Sentry (crashes), Grafana (performance), Plausible (analytics)
- **Communication**: Discord (team), Linear (tasks), Notion (specs)

---

_Last Updated: 2026-11-21 | Version: 1.0_
