//! Cloud OCR fallback (Azure AI Vision Read API) — **not implemented**.
//!
//! Per docs/security-plan.md ("In Use (Cloud OCR)") the flow is strictly
//! opt-in and per-batch consented:
//!
//! 1. user enables cloud OCR (Plus tier, explicit consent per batch),
//! 2. image is uploaded to Supabase Storage (SSE-AES256),
//! 3. an Edge Function calls Azure Read API (key kept in Supabase Vault),
//! 4. the image is deleted from Storage immediately after processing,
//! 5. only the extracted text is stored locally (and optionally synced).
//!
//! Billing/credit deduction and pricing are a hard boundary
//! (AGENTS.md "Boundaries") and require an explicit task before
//! implementation. This module intentionally contains no network code and
//! no credentials.

/// Marker for the cloud engine name stored in `ocr_results.engine`.
pub const CLOUD_ENGINE: &str = "azure_read";
