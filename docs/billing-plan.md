---
title: Billing & Monetization Plan
description: Freemium tiers, Stripe products, webhook contract, entitlements, and upgrade UX (deferred; boundary-guarded).
status: planned
last_updated: 2026-11-21
tags: [billing, stripe, entitlements, monetization, deferred]
---

> **Status: IMPLEMENTED (owner-requested, 2026-12-15)** — The owner lifted the
> boundary for this work. Tiers/prices/entitlements below follow
> `design-plan.md`/`ad-copy.md`; the payment rail is **Razorpay** (UPI-first,
> India) instead of Stripe — one-time orders, not a hosted subscription.
> Implemented: `profiles` billing columns (migration `0005_billing.sql`),
> `create-payment-order` + `verify-payment` Edge Functions (HMAC + order
> re-check, service-role profile update), `src/lib/billing.ts` entitlement
> logic (trial = Plus-equivalent, then Free), upgrade dialog, Free-tier
> import/sharing gates in the app, plan card in Settings → Account.
> Live charging still needs the owner's Razorpay `RAZORPAY_KEY_ID` /
> `RAZORPAY_KEY_SECRET` function secrets; without them the UI reports
> "payments not configured" and everything else keeps working.

## Table of contents

- [1. Tiers](#1-tiers)
- [2. Stripe products (planned)](#2-stripe-products-planned)
- [3. Webhook contract (planned)](#3-webhook-contract-planned)
- [4. Credit deduction boundary](#4-credit-deduction-boundary)
- [5. Entitlement checks](#5-entitlement-checks)
- [6. Upgrade UX](#6-upgrade-ux)
- [7. Test checklist](#7-test-checklist)
- [8. Status](#8-status)
- [9. Related documents](#9-related-documents)

---

# Billing & Monetization Plan (Design)

> **Purpose**: define the intended product/pricing surface and the ownership
> boundary for implementation. **No billing/auth/payment code may be changed
> without an explicit task** (`AGENTS.md` boundary). This document is a design
> record, not an implementation. Prices and tiers come from `design-plan.md`
> and `ad-copy.md`.

---

## 1. Tiers

| Tier | Price | Limits |
|------|-------|--------|
| Free | ₹0 | 1,000 images, local OCR, basic filters, 1 device |
| Personal Plus | ₹299/mo or ₹2,499/yr | 10,000 images, encrypted sync, handwriting, 5 cloud OCR credits |
| Professional | ₹899/mo | Unlimited images, multi-device sync, priority OCR, 100 cloud credits |

Optional lifetime plan is an experiment only (`design-plan.md`) — recurring
indexing costs make it risky.

---

## 2. Stripe products (planned)

| Product ID | Price | Interval |
|------------|-------|----------|
| `personal_plus_monthly` | ₹299 | month |
| `personal_plus_yearly` | ₹2,499 | year |
| `professional_monthly` | ₹899 | month |

Flow: Checkout Session (hosted, client-initiated) → Stripe webhook → update
`profiles.tier` → Billing Portal for self-service. Test in sandbox before
launch; never store card data locally.

> **Status:** Stripe products not created; webhook not implemented.

---

## 3. Webhook contract (planned)

| Event | Effect |
|-------|--------|
| `checkout.session.completed` | provision tier, grant trial credits (5 once) |
| `customer.subscription.updated` | sync `profiles.tier`, `current_period_end` |
| `customer.subscription.deleted` | downgrade to Free; keep local features, disable sync |
| `invoice.payment_failed` | grace period, notify user in app |

Webhook verification: Stripe signature check with secret in Supabase Vault;
idempotency key = event ID. All operations are transactional.

> **Status:** Edge Function webhook not implemented (explicit task required).

---

## 4. Credit deduction boundary

Cloud OCR credits are **only** deducted after a successful Azure Read response
and on the server side (Edge Function). Failed/partial OCR must not consume
credits. Credit changes are a billing subsystem — do not implement here.

> **Status:** The app-side opt-in cloud OCR fallback (`ocr/cloud.rs`) exists behind config; credit deduction, Edge Function billing enforcement, and live Azure usage remain deferred/owner-gated.

---

## 5. Entitlement checks

| Capability | Free | Plus | Pro |
|------------|------|------|-----|
| Local OCR + offline search | ✅ | ✅ | ✅ |
| Images | 1,000 | 10,000 | unlimited |
| Encrypted sync | ❌ | ✅ | ✅ |
| Handwriting OCR | ❌ | ✅ | ✅ |
| Cloud OCR credits | 0 | 5 | 100 |
| Smart collections | ❌ | ✅ | ✅ |
| Audit log / export / API | ❌ | ❌ | ✅ |

Client shows upgrade prompts but **server enforces** entitlements via RLS and
Edge Functions. A downgrade never deletes local data.

> **Status:** Entitlement enforcement not implemented.

---

## 6. Upgrade UX

- Entry points: onboarding step 6 (optional), sidebar plan card, Settings →
  Account, hitting the Free image limit.
- Pricing table with feature comparison; annual saves ~30%.
- Trial: 5 cloud OCR credits on first upgrade click (per `implementation-plan.md`).
- Graceful downgrade message: "Your local library and search still work. Sync
  is paused until you resubscribe."

> **Status:** Upgrade UI is a prototype in `web-ui/` settings (mock toasts only); not wired to billing.

---

## 7. Test checklist

- [ ] Sandbox checkout → webhook → `profiles.tier` updated
- [ ] Webhook replay is idempotent (same event ID twice)
- [ ] Failed payment keeps local features, disables sync only
- [ ] Credit deduction happens once per successful cloud OCR call
- [ ] Downgrade retains all local images and OCR results
- [ ] No card data or secrets in local logs/telemetry

---

## 8. Status

| Item | State | Notes |
|------|-------|-------|
| Pricing/tier design | 📐 defined | `design-plan.md`, `ad-copy.md` |
| Stripe products | ⬜ | not created |
| Edge Function webhook | ⬜ | not implemented (explicit task required) |
| Upgrade UI | 🟡 | prototype in `web-ui/` settings (mock toasts only) |
| Entitlement enforcement | ⬜ | not implemented |

Legend: 🟡 partial · 📐 designed only · ⬜ not started.

---

## 9. Related documents

| Topic | File |
|-------|------|
| Tier definitions | `docs/design-plan.md`, `docs/ad-copy.md` |
| Week 11 delivery | `docs/implementation-plan.md` |
| Auth/RLS design | `docs/security-plan.md`, `docs/database-plan.md` |
| Support for billing questions | `docs/support-plan.md` |
| Sync boundary | `docs/sync.md` |
