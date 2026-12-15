//! PDF embedded-text extraction (Workstream: PDF ingestion follow-up).
//!
//! PDFs are not rasterizable by the `image` crate, so they never enter
//! `SUPPORTED_EXTENSIONS`. SnapFind indexes their *text layer* instead via
//! `lopdf`: each page's embedded text becomes OCR-equivalent content
//! (engine `pdf_text`) and the document is searchable like any other
//! image. Scanned-image PDFs have no text layer — they index as
//! name-only rows (no OCR row) rather than failing the import.
//!
//! Page extraction is capped so a pathological document cannot stall an
//! import; the cap is recorded in the image metadata.

use std::path::Path;

use crate::error::AppError;

/// Maximum pages whose text is extracted per document.
pub const MAX_PDF_PAGES: usize = 50;

/// Extracted text layer of one PDF.
#[derive(Debug, Clone)]
pub struct PdfText {
    /// Per-page extracted text, in page order (empty string for pages
    /// without extractable text).
    pub pages: Vec<String>,
    /// Total page count in the document (may exceed extraction cap).
    pub total_pages: usize,
}

impl PdfText {
    /// All extracted text joined page-by-page.
    pub fn full_text(&self) -> String {
        self.pages
            .iter()
            .filter(|page| !page.trim().is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join("\n\n")
    }
}

/// Read the text layer of a PDF. Encrypted or malformed documents are a
/// clean error (the import skips the file and reports why).
pub fn extract_pdf_text(path: &Path) -> Result<PdfText, AppError> {
    let doc = lopdf::Document::load(path)
        .map_err(|err| AppError::InvalidInput(format!("could not read PDF: {err}")))?;
    let mut page_numbers: Vec<u32> = doc.get_pages().keys().cloned().collect();
    page_numbers.sort_unstable();
    let total_pages = page_numbers.len();
    let mut pages = Vec::new();
    for page_number in page_numbers.iter().take(MAX_PDF_PAGES) {
        // One unreadable page must not sink the document: record it empty.
        let text = doc
            .extract_text(&[*page_number])
            .unwrap_or_default();
        pages.push(text);
    }
    Ok(PdfText { pages, total_pages })
}

/// Build a minimal one-page PDF with the given text lines (test fixture,
/// shared with the import integration test in `commands/images.rs`).
#[cfg(test)]
pub(crate) fn fixture_pdf_bytes(lines: &[&str]) -> Vec<u8> {
    use lopdf::{Document, Object, Stream, dictionary};

    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
    });
    let mut content = String::from("BT /F1 24 Tf 100 700 Td ");
    for line in lines {
        content.push_str(&format!("({line}) Tj "));
        content.push_str("0 -30 Td ");
    }
    content.push_str("ET");
    let content_id = doc.add_object(Object::Stream(Stream::new(
        dictionary! {},
        content.into_bytes(),
    )));
    let page_id = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => pages_id,
        "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
        "Contents" => content_id,
        "Resources" => dictionary! { "Font" => dictionary! { "F1" => font_id } },
    });
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => vec![page_id.into()],
            "Count" => 1_u32,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes).expect("fixture pdf builds");
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture_pdf(path: &Path, lines: &[&str]) {
        std::fs::write(path, fixture_pdf_bytes(lines)).unwrap();
    }

    #[test]
    fn extracts_embedded_text_layer() {
        let path = std::env::temp_dir()
            .join(format!("snapfind-pdf-test-{}.pdf", std::process::id()));
        fixture_pdf(&path, &["Invoice total", "Due 2026"]);
        let extracted = extract_pdf_text(&path).unwrap();
        assert_eq!(extracted.total_pages, 1);
        let full = extracted.full_text();
        assert!(full.contains("Invoice total"), "got: {full}");
        assert!(full.contains("Due 2026"), "got: {full}");
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn garbage_is_a_clean_error_not_a_panic() {
        let path = std::env::temp_dir()
            .join(format!("snapfind-pdf-garbage-{}.pdf", std::process::id()));
        std::fs::write(&path, b"not a pdf at all").unwrap();
        assert!(extract_pdf_text(&path).is_err());
        std::fs::remove_file(&path).ok();
    }
}
