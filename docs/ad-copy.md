---
title: "PhotoText Search — Ad Copy"
description: "Marketing copy, headlines, pricing, objection handling, and launch announcement for PhotoText Search / SnapFind."
status: reference
last_updated: 2026-11-27
tags: [marketing, ad-copy, pricing]
---

# PhotoText Search — Ad Copy

> **Draft only; do not publish without product/privacy review.** Some original copy overstates offline operation, zero uploads and cross-device sync; the listed testimonials and metrics are unverified placeholders, not actual endorsements. The current desktop app has opt-in Jina ranking and Supabase gallery sharing. Device sync, mobile and billing are approved roadmap work but are not implemented. Use only claims that match active behavior in [`plan.md`](./plan.md).

## Table of contents

- [Headlines](#headlines)
- [Subheads](#subheads)
- [Problem Statement (Pain)](#problem-statement-pain)
- [Solution (Product)](#solution-product)
- [Key Differentiators](#key-differentiators)
- [Pricing](#pricing)
- [Social Proof (Beta)](#social-proof-beta)
- [Objection Handling](#objection-handling)
- [CTA Variations](#cta-variations)
- [Taglines (Short)](#taglines-short)
- [FAQ (Landing Page)](#faq-landing-page)
- [Launch Announcement (Blog/Twitter)](#launch-announcement-blogtwitter)
- [Metrics to Track (Post-Launch)](#metrics-to-track-post-launch)

## Headlines

### Primary (Hero)

**Find any image by what's written in it.**

### Variants

- Your screenshots, receipts, notes — searchable by text.
- Remember the text. Find the image. Instantly.
- Your local image library. One search box. Optional remote features are clearly opt-in.
- Google Photos searches the cloud. We search your computer.

---

## Subheads

- Type "wifi password" → see the screenshot from 3 months ago.
- Type "₹1499 January" → find that receipt instantly.
- Type "meeting agenda" → jump to the whiteboard photo.
- Search the local index offline. Optional AI/gallery sharing use the network; device sync is not available.

---

## Problem Statement (Pain)

You took a screenshot of an error message. Or photographed a receipt. Or saved a WiFi password from a café.

Now it is buried among thousands of images across folders on your computer.

You remember **what it says**. You don't remember **when** or **where**.

Google Photos makes you upload everything. Apple Live Text only works on Apple. Microsoft Recall only runs on new Windows PCs. TextSniper just copies to clipboard — no library, no search.

You waste minutes scrolling. Or give up and re-screenshot.

---

## Solution (Product)

**PhotoText Search** builds a local index of selected desktop folders, then lets you search by text inside those images. Jina AI ranking and gallery sharing are separate optional network features.

### How it works

1. **Point at a folder** (or your whole Pictures/Screenshots directory)
2. **Index runs locally** — local OCR and indexing do not upload files; optional Jina and gallery-sharing actions are separate
3. **Search** — type any word, number, phrase
4. **See results** — thumbnail + highlighted text snippet + date + folder
5. **Open original** — one click opens the actual image file

### Example searches that just work

```text
"password wifi"           → café photo from March
"₹1499"                   → Amazon receipt, January
"Pune railway"            → ticket screenshot, last week
"action items"            → whiteboard photo, yesterday
"order #48291"            → confirmation email screenshot
"blue building café"      → travel photo, no text needed (visual search coming)
```

---

## Key Differentiators

| What you want                                  | Google Photos | Apple Live Text | TextSniper   | **PhotoText Search**                |
| ---------------------------------------------- | ------------- | --------------- | ------------ | ----------------------------------- |
| Search local folders (not just camera roll)    | ❌            | ❌              | ❌           | ✅                                  |
| Cross-device (Windows + Android, Mac + iPhone) | ✅*           | ❌              | ❌           | Deferred                            |
| Works 100% offline                             | ❌            | ✅              | ✅           | Local core; optional cloud features |
| Zero image uploads                             | ❌            | ❌              | ✅           | Only when remote features are off   |
| Highlighted text in results                    | ❌            | ❌              | ❌           | ✅                                  |
| Date + folder filters                          | Limited       | ❌              | ❌           | ✅                                  |
| Duplicate detection                            | ❌            | ❌              | ❌           | ✅                                  |
| Screenshot-heavy workflows                     | Weak          | Weak            | Capture only | ✅ Native                           |

*Requires cloud backup enabled

---

## Pricing

### Free tier (proposed; no billing/limits are implemented)

- 1,000 images indexed
- 1 device
- English OCR
- Text + date + folder search
- Highlighted results
- Copy text, open original

### Personal Plus — proposed ₹299/month or ₹2,499/year (not implemented)

- Unlimited images
- Mobile + desktop sync (encrypted index only)
- Hindi + English + 5 more languages
- Handwriting recognition
- Full date ranges, smart collections
- Auto index backup

### Professional — proposed ₹899/month (not implemented)

- Team search, shared folders
- Invoice/receipt data extraction
- Audit log, export, API

**No lifetime deal.** Indexing and AI have ongoing costs.

---

## Social Proof (Beta)

No verified testimonials are recorded in this repository. Do not publish fabricated quotes; add user statements only with explicit permission and source/consent records.

---

## Objection Handling

**"Google Photos already does this."**

> Google Photos only searches images backed up to their cloud. It doesn't index your Downloads folder, your project screenshots, your local docs. And it uploads everything.

**"Apple Live Text works great."**

> Only on Apple devices. If you have a Windows laptop and an iPhone, your indexes don't talk to each other. PhotoText Search bridges that.

**"I don't have that many images."**

> The average knowledge worker has 5,000+ screenshots alone. Most users hit 1,000 images in their first week.

**"Is my data safe?"**

> Local indexing stays on-device. If you enable Jina ranking, selected OCR text and/or image previews are sent to Jina; if you share a gallery, selected photos are uploaded to Supabase. Device sync and SQLCipher encryption are not available.

---

## CTA Variations

### Website Hero

**[ Download for Windows ] [ Download for Mac ] [ Get TestFlight iOS ] [ Join Android Beta ]**

### Email/Waitlist

**Ready to stop scrolling?**  
Join 2,000+ beta users. Free tier is generous.  
[ Get Early Access ]

### Social (Twitter/LinkedIn)

Type "wifi password" → find the screenshot from March.  
Desktop-first. Local indexing, with separately disclosed optional network features.
phototext.search → [Link]

### App Store / Play Store (Short)

**Search your images by text.**  
Find text in local screenshots, receipts and notes. Optional remote features are disclosed.
[ Install ]

---

## Taglines (Short)

- Your visual memory, searchable.
- Text in. Image out.
- Where was that screenshot?
- Don't remember the date. Remember the text.
- Private by default. Powerful by design.

---

## FAQ (Landing Page)

**Q: Does it upload my photos?**  
A: Local OCR/indexing stays on your device. Optional Jina ranking can send text or image previews, and gallery sharing uploads the photos you choose. Device sync is not available.

**Q: What formats?**  
A: JPG, PNG, HEIC, WEBP, PDF (first page). Videos and RAW coming later.

**Q: How accurate is OCR?**  
A: Accuracy has not yet been measured against a published representative benchmark; see `ocr.md`.

**Q: Can I search without indexing everything?**  
A: Yes — pick specific folders. Screenshots folder is one click.

**Q: What happens at 1,000 images on Free?**  
A: Search keeps working. New images won't index until you upgrade or delete old ones.

**Q: Is there a Linux version?**  
A: Linux release packaging and OCR support are not verified; do not promise these formats/engines yet.

**Q: How does sync work?**  
A: Device sync is deferred and not available.

---

## Launch Announcement (Blog/Twitter)

**Title**: PhotoText Search — Find any image by what's written in it.

**Body**:
I built this because I had 30,000 screenshots across two laptops and a phone, and Google Photos didn't index my Downloads folder.

PhotoText Search is a local-first app that OCRs your images on-device and makes them searchable by text, date, and folder.

**Current implementation notes (not launch claims):**

- Desktop-first Tauri app; target OS/release packaging requires per-platform validation.
- Local OCR and SQLite/FTS5 indexing are implemented; accuracy/performance benchmarks are not yet published.
- Optional Jina ranking and Supabase gallery sharing are network features.
- Mobile, device sync, billing and Azure cloud OCR are deferred.

Use this section only after product, security and release review.

**Download**: phototext.search

---

## Metrics to Track (Post-Launch)

- Activation: % signups importing ≥5 images (target 40%)
- 7-day retention (target 25%)
- Searches/user/day (target 3)
- Free→Paid conversion (target 5%)
- Crash-free sessions (target >99.5%)
- Median search latency (target <100ms)
- Images indexed per user (median)
