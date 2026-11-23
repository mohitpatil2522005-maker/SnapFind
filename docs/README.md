---
title: "PhotoText Search — Documentation Index"
description: "Index hub for the PhotoText Search (SnapFind) project documentation"
status: reference
last_updated: 2026-11-21
tags: [index, documentation, project]
---

# PhotoText Search — Project Documentation Index

## Overview

**Product**: PhotoText Search (aka SnapFind)  
**Tagline**: Find any image by what's written in it.  
**Core Value**: Private, cross-device search for text inside your images — screenshots, receipts, notes, photos.

## Table of contents

- [Documentation Structure](#documentation-structure)
- [Quick Reference](#quick-reference)
- [Development Phases](#development-phases)
- [Key Differentiators](#key-differentiators)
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
| `implementation-plan.md`            | Week-by-week breakdown (12 weeks), tasks, acceptance criteria, parallel tracks                                    | Engineering, Project Management  |
| `database-plan.md`                  | SQLite schema, migrations, queries, PowerSync config, Supabase schema, performance tuning                         | Backend, Database Engineers      |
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
| `face-search.md`                    | Local YuNet + SFace face search: detection/descriptor pipeline, People clustering, IPC, privacy model             | Backend, Frontend, QA            |
| `visual-groups-and-image-search.md` | Image-as-query search, SnapFind-only photo groups (schema 005, clustering), header theme/Settings split           | Backend, Frontend, Design        |
| `contributing.md`                   | Dev setup, conventions, branching/commits/PR review checklist                                                     | All contributors                 |
| `onboarding-plan.md`                | First-run flow, platform permissions, activation metrics                                                          | Product, Frontend, Mobile        |
| `feature-screenshot-suggestions.md` | Engineering spec: screenshot/image-save interception, background analysis, three-suggestion name-before-save flow | Product, Frontend, Design        |
| `accessibility-plan.md`             | WCAG 2.2 AA, keyboard contract, screen-reader matrix, CI gate                                                     | Design, Frontend, QA             |
| `i18n-plan.md`                      | Locales, Intl formatting, OCR language mapping, translation workflow                                              | Product, Frontend                |
| `observability-plan.md`             | Opt-in telemetry, metrics, logs, Sentry scrubbing, alerts                                                         | Engineering, Ops                 |
| `support-plan.md`                   | FAQ, ticket taxonomy/SLAs, diagnostics bundle, escalation                                                         | Support, Product                 |
| `billing-plan.md`                   | Tiers, Stripe products/webhooks, entitlements, upgrade UX (design only)                                           | Product, Legal, Backend          |
| `legal-plan.md`                     | Privacy policy outline, compliance mapping, store disclosures, launch gates                                       | Legal, Product, Release          |

---

## Quick Reference

### Tech Stack

| Layer            | Choice                                                                       |
| ---------------- | ---------------------------------------------------------------------------- |
| Framework        | Tauri 2.0 (React 19 + TypeScript + Rust)                                     |
| UI               | Tailwind CSS + Radix UI                                                      |
| State            | Legend-State (local-first; PowerSync + Supabase sync planned)                |
| Local DB         | SQLite + SQLCipher + FTS5                                                    |
| Sync             | PowerSync + Supabase (PostgreSQL)                                            |
| Auth             | Supabase Auth (Email, Google, Apple)                                         |
| On-Device OCR    | `tauri-plugin-device-ai-apis` (Windows OCR, Apple Vision, ML Kit, Tesseract) |
| Cloud OCR        | Azure AI Vision (Read API, $1.50/1K pages)                                   |
| Image Processing | Rust `image` crate                                                           |
| Crash Reporting  | Sentry                                                                       |
| Analytics        | Plausible (opt-in, privacy-friendly)                                         |

### Platforms & Distribution

| Platform | Format               | Channel                            | Update                  |
| -------- | -------------------- | ---------------------------------- | ----------------------- |
| Windows  | MSIX + .exe          | GitHub Releases, Winget, Scoop     | Tauri Updater           |
| macOS    | DMG (notarized)      | GitHub Releases, Homebrew          | Tauri Updater + Sparkle |
| Linux    | AppImage, .deb, .rpm | GitHub Releases, Flathub, AUR      | Tauri Updater           |
| iOS      | .ipa                 | TestFlight → App Store             | App Store               |
| Android  | .aab                 | Play Console Internal → Play Store | Play Store              |

### Pricing (INR)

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

## Development Phases

### Phase 0: Foundation (Week 0)

- [x] Tauri 2.0 desktop app foundation
- [x] OCR plugin prototype (on-device OCR)
- [x] SQLite + FTS5 benchmark
- [ ] CI/CD setup (workflows not yet present)

### Phase 1: Desktop Core (Weeks 1–4)

- [x] Folder import + deduplication + thumbnails
- [x] On-device OCR pipeline (desktop platforms)
- [x] Search with FTS5 + highlighted snippets
- [x] Image detail view + settings + platform polish

### Phase 2: Mobile MVP (Weeks 5–6) — deferred

- [ ] Android: MediaStore picker, WorkManager indexing, ML Kit OCR
- [ ] iOS: PHPicker, BGProcessingTask, Vision Framework
- [ ] Shared search UI (responsive)

### Phase 3: Sync & Beta (Weeks 7–10) — deferred

- [ ] PowerSync + Supabase setup
- [ ] Encrypted index sync (device pairing via QR)
- [ ] Load testing (10K–100K images)
- [ ] Closed beta (20 users, 7-day retention ≥40%)

### Phase 4: Launch (Weeks 11–12) — deferred

- [ ] Stripe billing (Personal Plus, Professional)
- [ ] Landing page, docs, support channels
- [ ] App Store / Play Store submission
- [ ] Public launch + monitoring

---

## Key Differentiators

| Feature                                | Google Photos | Apple Live Text | TextSniper   | **PhotoText Search** |
| -------------------------------------- | ------------- | --------------- | ------------ | -------------------- |
| Local folder indexing                  | ❌            | ❌              | ❌           | ✅                   |
| Cross-device (Win+Android, Mac+iPhone) | ✅*           | ❌              | ❌           | ✅                   |
| 100% offline                           | ❌            | ✅              | ✅           | ✅                   |
| Zero image uploads                     | ❌            | ❌              | ✅           | ✅                   |
| Highlighted text in results            | ❌            | ❌              | ❌           | ✅                   |
| Date + folder filters                  | Limited       | ❌              | ❌           | ✅                   |
| Duplicate detection                    | ❌            | ❌              | ❌           | ✅                   |
| Screenshot-heavy workflows             | Weak          | Weak            | Capture only | ✅ Native            |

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
