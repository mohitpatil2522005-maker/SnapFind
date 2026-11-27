---
title: Internationalization Plan — en, hi
description: UI localization strategy, i18next setup, date/number formatting, OCR language mapping, typography, and translation workflow.
status: planned
last_updated: 2026-11-27
tags: [i18n, localization, hindi, translation]
---

## Table of contents

- [1. Scope & locales](#1-scope--locales)
- [2. Stack & configuration](#2-stack--configuration)
- [3. Date, number & currency formatting](#3-date-number--currency-formatting)
- [4. OCR language mapping](#4-ocr-language-mapping)
- [5. Typography & layout](#5-typography--layout)
- [6. Translation workflow](#6-translation-workflow)
- [7. Test checklist](#7-test-checklist)
- [8. Example strings](#8-example-strings)
- [9. Implementation status (snapshot)](#9-implementation-status-snapshot)
- [10. Related documents](#10-related-documents)

---

# Internationalization Plan — en, hi first

> **Purpose**: define how UI copy, dates/numbers, and OCR languages are
> localized without leaking search text or breaking accessibility. Ongoing
> track from Week 8 in `implementation-plan.md`.

---

## 1. Scope & locales

| Phase       | Locales                      | Notes                                                  |
| ----------- | ---------------------------- | ------------------------------------------------------ |
| Launch      | `en`, `hi`                   | Hindi is a core target user segment (`design-plan.md`) |
| Post-launch | `es`, `fr`, `de`, `ja`, `zh` | Community translations                                 |
| Later       | `ar`, `he`                   | RTL requires layout audit first                        |

**Non-goals**: translating OCR output (engines return text in the detected
language); visual/semantic search; changing tier pricing by locale.

> **Status:** i18n is not implemented — `i18next` is not added. The `language` setting key is defined in `002_tags.sql` but resource bundles do not exist yet.

---

## 2. Stack & configuration

```ts
// src/lib/i18n/index.ts
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

i18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  resources: { en: { translation: {} }, hi: { translation: {} } },
});
```

- `react-i18next` in the webview; language persisted in the `settings` table
  (`language` key, already defined in `002_tags.sql`).
- Namespaces: `common`, `onboarding`, `library`, `search`, `settings`, `errors`.
- Key convention: `screen.element.action`, e.g.
  `search.bar.placeholder`, `settings.ocr.confidenceLabel`.
- No concatenated sentences in code; use interpolation:
  `"Found {{count}} results"`.

> **Status:** `i18next` / `react-i18next` dependencies not added; `en` / `hi` resource bundles not created.

---

## 3. Date, number & currency formatting

| Data          | Formatter                                                           | Example                        |
| ------------- | ------------------------------------------------------------------- | ------------------------------ |
| Image dates   | `Intl.DateTimeFormat(locale, { dateStyle: 'medium' })`              | `18 Nov 2026` / `१८ नवंबर २०२६` |
| Relative time | `Intl.RelativeTimeFormat`                                           | "2 days ago" / "2 दिन पहले"     |
| Numbers       | `Intl.NumberFormat(locale)`                                         | `1,248` / `१,२४८`              |
| Prices        | `Intl.NumberFormat(locale, { style: 'currency', currency: 'INR' })` | `₹299`                         |

Timestamps remain Unix milliseconds in the DB and over IPC; formatting happens
only in the renderer. Never format on the Rust side.

---

## 4. OCR language mapping

UI locale is independent of OCR languages. The `ocr_languages` setting is a
JSON array of engine tags (`["en", "hi"]`) — see `ocr.md`.

| UI locale      | Suggested default OCR languages | Engine notes                                 |
| -------------- | ------------------------------- | -------------------------------------------- |
| `en`           | `["en"]`                        | all platforms                                |
| `hi`           | `["en", "hi"]`                  | Windows OCR, Apple Vision, ML Kit Devanagari |
| `es`/`fr`/`de` | `["en", "<locale>"]`            | engine-dependent; fall back to `en`          |
| `ja`/`zh`      | `["en", "<locale>"]`            | ML Kit script modules required on Android    |

Changing the UI locale must not silently change OCR languages; show a Settings
hint when the suggested languages are not installed.

---

## 5. Typography & layout

- Load a Devanagari-capable font (e.g. Noto Sans Devanagari) for `hi`; keep
  `Geist`/system stack for Latin (`web-ui` uses `next/font`).
- Allow up to 30% text expansion for German/Spanish strings: buttons wrap,
  no fixed-width truncation of primary labels.
- Hindi numerals may use Devanagari digits via `Intl`; keep file paths and
  hashes in ASCII (never localize identifiers).
- RTL (later): use logical CSS properties (`ps`/`pe`, `start`/`end`) and mirror
  icons; audit dialogs and the sidebar first.

> **Status:** Devanagari font loading not configured; `web-ui` uses `Intl` ad hoc.

---

## 6. Translation workflow

```text
extract keys (i18next parser) → en/source.json
  → translate to hi/source.json (reviewer: native speaker)
  → pseudo-locale test (en-XA) for expansion/missing keys
  → CI check: all locales have identical key sets
```

- Never machine-translate privacy/legal copy without human review.
- Keep `errorCodes` stable (`AppError.code`) and translate only the message.
- Missing keys fall back to `en` and log a `debug!`-level warning in dev.

> **Status:** Pseudo-locale CI check not configured.

---

## 7. Test checklist

- [ ] `en` and `hi` have identical key sets (CI)
- [ ] Pseudo-locale reveals no clipped or overlapping text at 200% zoom
- [ ] Date/number/price formatting verified in both locales
- [ ] Search still finds Hindi OCR text (unicode61 tokenizer) — see `search-subsystem.md`
- [ ] Changing language persists across restart
- [ ] Screen reader announces localized labels (`accessibility-plan.md`)
- [ ] Onboarding privacy copy reviewed by a native Hindi speaker

---

## 8. Example strings

| Key                            | English                                                                                              | Hindi                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `search.bar.placeholder`       | Search the text inside your images…                                                                  | अपनी छवियों के भीतर का टेक्स्ट खोजें…                                                                  |
| `onboarding.privacy.body`      | Your library stays on this device by default; optional remote features may send the data you choose. | आपकी लाइब्रेरी डिफ़ॉल्ट रूप से इसी डिवाइस पर रहती है; वैकल्पिक ऑनलाइन सुविधाएँ आपके चुने हुए डेटा को भेज सकती हैं। |
| `library.stats.indexed`        | Images indexed                                                                                       | अनुक्रमित छवियाँ                                                                                   |
| `settings.ocr.confidenceLabel` | Confidence threshold                                                                                 | विश्वास सीमा                                                                                     |

---

## 9. Implementation status (snapshot)

| Item                             | State | Notes                       |
| -------------------------------- | ----- | --------------------------- |
| `i18next` / `react-i18next` deps | ⬜    | not added                   |
| `language` setting key           | ✅    | defined in `002_tags.sql`   |
| `en` / `hi` resource bundles     | ⬜    | not created                 |
| Intl date/number helpers         | 🟡    | `web-ui` uses `Intl` ad hoc |
| Devanagari font loading          | ⬜    | not configured              |
| Pseudo-locale CI check           | ⬜    | not configured              |

Legend: ✅ implemented · 🟡 partial · ⬜ not started.

---

## 10. Related documents

| Topic                        | File                          |
| ---------------------------- | ----------------------------- |
| Ongoing track (Week 8+)      | `docs/implementation-plan.md` |
| Onboarding copy to translate | `docs/onboarding-plan.md`     |
| OCR language configuration   | `docs/ocr.md`                 |
| Localized accessible names   | `docs/accessibility-plan.md`  |
| UI prototype                 | `web-ui/README.md`            |
