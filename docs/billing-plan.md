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

---

## 4. Credit deduction boundary

Cloud OCR credits are **only** deducted after a successful Azure Read response
and on the server side (Edge Function). Failed/partial OCR must not consume
credits. Credit changes are a billing subsystem — do not implement here.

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

---

## 6. Upgrade UX

- Entry points: onboarding step 6 (optional), sidebar plan card, Settings →
  Account, hitting the Free image limit.
- Pricing table with feature comparison; annual saves ~30%.
- Trial: 5 cloud OCR credits on first upgrade click (per `implementation-plan.md`).
- Graceful downgrade message: "Your local library and search still work. Sync
  is paused until you resubscribe."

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
