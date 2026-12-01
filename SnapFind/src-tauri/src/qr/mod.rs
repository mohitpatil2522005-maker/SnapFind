//! QR-code photo sharing: bridges the AlterSend P2P Node sidecar over NDJSON
//! on stdin/stdout. The sidecar is spawned lazily and reused for every request.

pub mod sidecar;
