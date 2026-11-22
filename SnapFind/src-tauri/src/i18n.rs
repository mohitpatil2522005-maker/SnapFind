//! UI locale registry and localization metadata shared with the renderer.
//!
//! The renderer owns the translation catalogs (`SnapFind/src/lib/i18n/**`);
//! the backend owns the metadata both processes must agree on:
//!
//! * the **writing direction** (`ltr` / `rtl`) for a locale — the renderer
//!   mirrors it onto `<html dir>` so layout, icons and focus order flip;
//! * the **BCP-47 tag** used for `Intl.DateTimeFormat` / `Intl.NumberFormat`,
//!   so dates, times and numbers are formatted regionally;
//! * the **OCR engine languages suggested for a UI locale**
//!   (docs/i18n-plan.md §4). The UI locale never silently changes OCR
//!   languages — it only proposes a default the user can edit.
//!
//! Keeping this table in Rust means the settings window can offer a locale
//! picker with correct direction metadata even before a translation catalog
//! exists for that locale (the renderer then falls back to English copy while
//! still applying the locale's number and date formats).

use serde::Serialize;

/// Text direction of a locale.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Direction {
    /// Left-to-right (Latin, Devanagari, CJK …).
    Ltr,
    /// Right-to-left (Arabic, Hebrew …).
    Rtl,
}

impl Direction {
    /// Value written to the `dir` attribute of `<html>`.
    pub fn as_str(self) -> &'static str {
        match self {
            Direction::Ltr => "ltr",
            Direction::Rtl => "rtl",
        }
    }
}

/// Metadata for one supported UI locale.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocaleInfo {
    /// Short locale code used as the persisted `language` setting value.
    pub code: String,
    /// English name of the language (for logs and diagnostics).
    pub english_name: String,
    /// Name of the language in the language itself (shown in the picker).
    pub native_name: String,
    /// `"ltr"` or `"rtl"`.
    pub dir: String,
    /// BCP-47 tag to pass to `Intl` formatters in the renderer.
    pub intl_locale: String,
    /// OCR engine language tags suggested when this UI locale is selected.
    pub suggested_ocr_languages: Vec<String>,
}

/// Static description of one supported UI locale.
#[derive(Debug, Clone, Copy)]
pub struct LocaleSpec {
    /// Short locale code used as the persisted `language` setting value.
    pub code: &'static str,
    /// English name of the language (for logs and diagnostics).
    pub english_name: &'static str,
    /// Name of the language in the language itself (shown in the picker).
    pub native_name: &'static str,
    /// Whether the language is written right-to-left.
    pub rtl: bool,
    /// BCP-47 tag to pass to `Intl` formatters in the renderer.
    pub intl_locale: &'static str,
    /// OCR engine language tags suggested when this UI locale is selected.
    pub suggested_ocr_languages: &'static [&'static str],
}

/// Locales the app knows about.
///
/// Launch locales are `en` and `hi`; the rest follow docs/i18n-plan.md
/// (`es`, `fr`, `de`, `ja`, `zh`, then the RTL locales `ar` and `he`).
/// A locale without a translation catalog still contributes its direction and
/// regional formatting to the renderer.
pub const SUPPORTED_LOCALES: &[LocaleSpec] = &[
    LocaleSpec {
        code: "en",
        english_name: "English",
        native_name: "English",
        rtl: false,
        intl_locale: "en-US",
        suggested_ocr_languages: &["en"],
    },
    LocaleSpec {
        code: "hi",
        english_name: "Hindi",
        native_name: "हिन्दी",
        rtl: false,
        intl_locale: "hi-IN",
        suggested_ocr_languages: &["en", "hi"],
    },
    LocaleSpec {
        code: "es",
        english_name: "Spanish",
        native_name: "Español",
        rtl: false,
        intl_locale: "es-ES",
        suggested_ocr_languages: &["en", "es"],
    },
    LocaleSpec {
        code: "fr",
        english_name: "French",
        native_name: "Français",
        rtl: false,
        intl_locale: "fr-FR",
        suggested_ocr_languages: &["en", "fr"],
    },
    LocaleSpec {
        code: "de",
        english_name: "German",
        native_name: "Deutsch",
        rtl: false,
        intl_locale: "de-DE",
        suggested_ocr_languages: &["en", "de"],
    },
    LocaleSpec {
        code: "ja",
        english_name: "Japanese",
        native_name: "日本語",
        rtl: false,
        intl_locale: "ja-JP",
        suggested_ocr_languages: &["en", "ja"],
    },
    LocaleSpec {
        code: "zh",
        english_name: "Chinese",
        native_name: "简体中文",
        rtl: false,
        intl_locale: "zh-CN",
        suggested_ocr_languages: &["en", "zh"],
    },
    LocaleSpec {
        code: "ar",
        english_name: "Arabic",
        native_name: "العربية",
        rtl: true,
        intl_locale: "ar-SA",
        suggested_ocr_languages: &["en", "ar"],
    },
    LocaleSpec {
        code: "he",
        english_name: "Hebrew",
        native_name: "עברית",
        rtl: true,
        intl_locale: "he-IL",
        suggested_ocr_languages: &["en", "he"],
    },
];

/// Fallback used when the persisted `language` setting is unknown or empty.
pub const FALLBACK_LOCALE: &str = "en";

/// Normalize a locale string to its short code.
///
/// Accepts `en`, `EN`, `en-US`, `hi_in` … and returns the short code
/// (`"en"`). Unknown locales fall back to [`FALLBACK_LOCALE`].
pub fn normalize_locale(code: &str) -> &'static str {
    let head = code.trim().split(['-', '_']).next().unwrap_or_default();
    let head = head.to_ascii_lowercase();
    if head.is_empty() {
        return FALLBACK_LOCALE;
    }
    SUPPORTED_LOCALES
        .iter()
        .find(|locale| locale.code == head)
        .map(|locale| locale.code)
        .unwrap_or(FALLBACK_LOCALE)
}

/// Metadata for a locale code, if the app knows it.
pub fn locale_info(code: &str) -> Option<LocaleInfo> {
    let normalized = normalize_locale(code);
    let spec = SUPPORTED_LOCALES
        .iter()
        .find(|locale| locale.code == normalized)?;
    Some(LocaleInfo {
        code: spec.code.to_string(),
        english_name: spec.english_name.to_string(),
        native_name: spec.native_name.to_string(),
        dir: direction(spec.code).as_str().to_string(),
        intl_locale: spec.intl_locale.to_string(),
        suggested_ocr_languages: spec
            .suggested_ocr_languages
            .iter()
            .map(|language| language.to_string())
            .collect(),
    })
}

/// Writing direction for a locale code.
pub fn direction(code: &str) -> Direction {
    let normalized = normalize_locale(code);
    match SUPPORTED_LOCALES
        .iter()
        .find(|locale| locale.code == normalized)
    {
        Some(locale) if locale.rtl => Direction::Rtl,
        _ => Direction::Ltr,
    }
}

/// Whether a locale is written right-to-left.
pub fn is_rtl(code: &str) -> bool {
    direction(code) == Direction::Rtl
}

/// BCP-47 tag to use for `Intl` formatting in the renderer.
pub fn intl_locale(code: &str) -> &'static str {
    let normalized = normalize_locale(code);
    SUPPORTED_LOCALES
        .iter()
        .find(|locale| locale.code == normalized)
        .map(|locale| locale.intl_locale)
        .unwrap_or("en-US")
}

/// OCR engine languages suggested for a UI locale.
///
/// Always contains the fallback `"en"` so an image in a language the engine
/// cannot read is still searchable in whatever it can read; the user can
/// override the list in the settings window.
pub fn ocr_language_suggestions(ui_locale: &str) -> Vec<String> {
    let normalized = normalize_locale(ui_locale);
    SUPPORTED_LOCALES
        .iter()
        .find(|locale| locale.code == normalized)
        .map(|locale| {
            locale
                .suggested_ocr_languages
                .iter()
                .map(|language| language.to_string())
                .collect()
        })
        .unwrap_or_else(|| vec!["en".to_string()])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_case_and_region() {
        assert_eq!(normalize_locale("EN"), "en");
        assert_eq!(normalize_locale("en-US"), "en");
        assert_eq!(normalize_locale("hi_in"), "hi");
        assert_eq!(normalize_locale("ar-SA"), "ar");
    }

    #[test]
    fn unknown_locale_falls_back_to_english() {
        assert_eq!(normalize_locale("xx"), FALLBACK_LOCALE);
        assert_eq!(normalize_locale(""), FALLBACK_LOCALE);
        assert_eq!(normalize_locale("   "), FALLBACK_LOCALE);
    }

    #[test]
    fn rtl_locales_are_flagged() {
        assert!(is_rtl("ar"));
        assert!(is_rtl("he-IL"));
        assert!(!is_rtl("en"));
        assert!(!is_rtl("hi"));
    }

    #[test]
    fn direction_as_str_matches_html_attribute() {
        assert_eq!(direction("ar").as_str(), "rtl");
        assert_eq!(direction("en").as_str(), "ltr");
    }

    #[test]
    fn intl_locale_is_regional() {
        assert_eq!(intl_locale("hi"), "hi-IN");
        assert_eq!(intl_locale("ja"), "ja-JP");
        assert_eq!(intl_locale("xx"), "en-US");
    }

    #[test]
    fn hindi_suggests_english_and_hindi() {
        assert_eq!(ocr_language_suggestions("hi"), vec!["en", "hi"]);
    }

    #[test]
    fn unknown_locale_suggests_english_only() {
        assert_eq!(ocr_language_suggestions("xx"), vec!["en"]);
    }

    #[test]
    fn every_locale_has_direction_and_native_name() {
        for locale in SUPPORTED_LOCALES {
            assert!(!locale.native_name.is_empty());
            assert!(!locale.english_name.is_empty());
            assert!(!locale.intl_locale.is_empty());
            let info = locale_info(locale.code).unwrap();
            assert!(info.dir == "ltr" || info.dir == "rtl");
        }
    }

    #[test]
    fn rtl_set_matches_the_documented_plan() {
        let rtl: Vec<&str> = SUPPORTED_LOCALES
            .iter()
            .filter(|locale| locale.rtl)
            .map(|locale| locale.code)
            .collect();
        assert_eq!(rtl, vec!["ar", "he"]);
    }
}
