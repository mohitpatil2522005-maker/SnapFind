---
title: "SnapFind Privacy Policy (DRAFT)"
description: "Draft privacy policy reflecting the shipped local-first architecture. Requires counsel review and publication at a stable URL before launch (docs/legal-plan.md)."
status: draft
tags: [legal, privacy]
---

# SnapFind Privacy Policy — DRAFT

> **Status:** Draft written from the current codebase (`docs/legal-plan.md`).
> Not yet reviewed by counsel or published. Do not present as final until the
> launch gates in `legal-plan.md` §5 pass. Effective date and publisher
> identity to be completed before publication.

## 1. What SnapFind is

SnapFind ("the app") finds text inside images on your own device. Photo
import, OCR, thumbnails and the search index run locally on your computer
or phone. The app has no account of its own: cloud sign-in, when you use
it, is provided by our subprocessors below.

## 2. What stays on your device

The following never leave your device unless you explicitly enable an
optional feature in §4:

- your photos and images (originals are indexed, never moved or copied
  by indexing itself);
- extracted OCR text, thumbnails, face descriptors, and the local
  search index (SQLite database + FTS5);
- folder paths and filenames;
- your settings and preferences.

Your local database is stored **unencrypted** on your device (plain
SQLite). Anyone able to sign in to your device account could read the
extracted text. Protect your device account accordingly. The app states
this in Settings → About.

## 3. What we collect

- **No analytics or telemetry.** SnapFind contains no analytics SDK and
  sends no usage counters. Diagnostics are generated only when you
  explicitly export them (Settings → Advanced) and are shared only if
  you choose to send them.
- **Cloud account (optional).** If you sign in with email, our auth
  subprocessor stores your email address and a password hash to run
  sign-in. A local-only on-device account (username + password hash on
  the device) also exists and needs no network.
- **Payments (optional).** If you subscribe, payment processing is
  handled by our payment subprocessor. Card details go directly to the
  processor; the app never sees or stores them. We store the resulting
  subscription tier and period dates on your account profile.
- **Sharing (optional).** Photos you explicitly select for a shared
  gallery are uploaded to our storage subprocessor under your account.

## 4. Optional processing you control

- **AI search ranking (Jina, off by default).** Only if you enable it
  and add your own API key: OCR text and/or downscaled thumbnails of
  indexed images, and your search queries, are sent to Jina AI.
- **Cloud OCR fallback (off by default).** Only if you enable it and
  configure your own endpoint URL: images that fail local OCR are sent
  to *your* endpoint (your own Edge Function), which is the processor
  for that copy. SnapFind ships with no cloud-OCR key.
- **Gallery sharing.** Only photos you select are uploaded, to create a
  shareable gallery link.
- **Device sync.** Not shipped. Library sync is not enabled in current
  builds; see `docs/sync.md`.

## 5. Retention

- Local data: until you delete images or reset the index in the app.
- Shared gallery photos: until you delete the gallery.
- Cloud-account data: until the account is deleted (see §7).
- Cloud OCR copies (your endpoint): governed by your endpoint's
  retention; the recommended endpoint deletes the image after
  processing (see `docs/ocr.md`).

## 6. Subprocessors

| Provider | Purpose | Data involved |
|----------|---------|---------------|
| Supabase | Auth, gallery storage/database | email, password hash, shared photos |
| Jina AI | Optional AI ranking (off by default) | OCR text, thumbnails, queries |
| Razorpay | Subscription payments | payment transaction data (processor-side) |
| Microsoft Azure | Only via *your* cloud-OCR endpoint | images you send there |

We do not sell personal information. We do not use your photos or OCR
text to train models.

## 7. Your rights

Subject to applicable law (GDPR, India's DPDP Act, CCPA/CPRA):

- **Access / export:** your library is on your device and readable via
  the export mechanisms in the app; contact us for account data.
- **Deletion:** delete images and reset the index in-app at any time;
  contact us to delete cloud account data.
- **Consent withdrawal:** turn off Jina ranking, cloud OCR or sharing
  in Settings at any time; processing stops immediately.

## 8. Children

SnapFind is not directed at children under 13 and makes no knowing
collection of data from children.

## 9. Changes and contact

Material changes will be announced in the app/release notes before they
take effect. Privacy contact: privacy@phototextsearch.com (to be
confirmed before publication).
