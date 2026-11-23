//! Vector math + in-process caches for semantic search.
//!
//! Vectors are L2-normalised once, so cosine similarity is a plain dot
//! product. The matrix cache is keyed by a cheap `MAX(created_at)` stamp per
//! kind, so it is only re-read when the indexer actually wrote something.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use rusqlite::Connection;

use crate::db::semantic::{load_vectors, vector_stamp};
use crate::db::semantic_models::EmbeddingKind;

/// RRF damping constant (Cormack et al. use 60).
pub const RRF_K: f64 = 60.0;

/// Encode an f32 slice as little-endian bytes for SQLite BLOB storage.
pub fn to_blob(vector: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(vector.len() * 4);
    for value in vector {
        out.extend_from_slice(&value.to_le_bytes());
    }
    out
}

/// Decode a BLOB produced by [`to_blob`]. Trailing bytes are ignored.
pub fn from_blob(blob: &[u8]) -> Result<Vec<f32>, String> {
    if blob.len() % 4 != 0 {
        return Err(format!(
            "embedding blob length {} is not a multiple of 4",
            blob.len()
        ));
    }
    Ok(blob
        .chunks_exact(4)
        .map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
        .collect())
}

/// Scale a vector to unit length in place. Returns `false` for zero vectors.
pub fn normalize(vector: &mut [f32]) -> bool {
    let norm = vector
        .iter()
        .map(|v| f64::from(*v) * f64::from(*v))
        .sum::<f64>()
        .sqrt();
    if !norm.is_finite() || norm < 1e-12 {
        return false;
    }
    let norm = norm as f32;
    for value in vector.iter_mut() {
        *value /= norm;
    }
    true
}

pub fn dot(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// Cosine similarity. Falls back to 0 when dimensions differ.
#[cfg(test)]
pub fn cosine(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let (na, nb) = (norm(a), norm(b));
    if na < 1e-12 || nb < 1e-12 {
        return 0.0;
    }
    dot(a, b) / (na * nb)
}

#[cfg(test)]
fn norm(v: &[f32]) -> f32 {
    v.iter()
        .map(|x| f64::from(*x) * f64::from(*x))
        .sum::<f64>()
        .sqrt() as f32
}

/// Reciprocal rank fusion term for a 1-based rank.
pub fn rrf(rank: usize) -> f64 {
    1.0 / (RRF_K + rank as f64)
}

const QUERY_TTL: Duration = Duration::from_secs(300);
const RERANK_TTL: Duration = Duration::from_secs(300);
const MAX_QUERY_ENTRIES: usize = 64;
const MAX_RERANK_ENTRIES: usize = 32;

#[derive(Default)]
struct KindCache {
    stamp: i64,
    loaded: bool,
    vectors: HashMap<String, Arc<Vec<f32>>>,
}

#[derive(Default)]
struct Inner {
    text: KindCache,
    image: KindCache,
    queries: HashMap<String, (Instant, Arc<Vec<f32>>)>,
    reranks: HashMap<String, (Instant, Vec<(usize, f32)>)>,
}

/// Shared, Tauri-managed cache used by search and the indexer.
#[derive(Default)]
pub struct EmbeddingCache {
    inner: Mutex<Inner>,
}

impl EmbeddingCache {
    pub fn new() -> Self {
        Self::default()
    }

    /// Load one channel from SQLite if its stamp changed. Safe to call on
    /// every search; the common case is a single indexed `MAX()` query.
    pub fn ensure_loaded(&self, conn: &Connection, kind: EmbeddingKind) -> Result<(), String> {
        let stamp = vector_stamp(conn, kind).map_err(|e| e.to_string())?;
        {
            let guard = self.inner.lock().map_err(|_| "embedding cache poisoned")?;
            let cache = Self::channel(&guard, kind);
            if cache.loaded && cache.stamp == stamp {
                return Ok(());
            }
        }

        // Read outside the lock so a slow DB read never blocks a search.
        let vectors = load_vectors(conn, kind).map_err(|e| e.to_string())?;
        let mut guard = self.inner.lock().map_err(|_| "embedding cache poisoned")?;
        let cache = Self::channel_mut(&mut guard, kind);
        cache.vectors = vectors
            .into_iter()
            .map(|(id, vector)| (id, Arc::new(vector)))
            .collect();
        cache.stamp = stamp;
        cache.loaded = true;
        Ok(())
    }

    /// Top `limit` images by similarity to `query`, highest first.
    pub fn top_k(&self, kind: EmbeddingKind, query: &[f32], limit: usize) -> Vec<(String, f32)> {
        let snapshot: Vec<(String, Arc<Vec<f32>>)> = {
            let guard = match self.inner.lock() {
                Ok(guard) => guard,
                Err(_) => return Vec::new(),
            };
            let cache = Self::channel(&guard, kind);
            cache
                .vectors
                .iter()
                .map(|(id, vector)| (id.clone(), Arc::clone(vector)))
                .collect()
        };

        let mut scored: Vec<(String, f32)> = snapshot
            .into_iter()
            .map(|(id, vector)| {
                let score = dot(query, &vector);
                (id, if score.is_finite() { score } else { 0.0 })
            })
            .collect();
        scored.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.0.cmp(&b.0))
        });
        scored.truncate(limit);
        scored
    }

    /// Every loaded vector of one kind, cloned. Used by visual grouping,
    /// which needs the whole matrix rather than a top-k slice.
    pub fn snapshot(&self, kind: EmbeddingKind) -> Vec<(String, Vec<f32>)> {
        let guard = match self.inner.lock() {
            Ok(guard) => guard,
            Err(_) => return Vec::new(),
        };
        Self::channel(&guard, kind)
            .vectors
            .iter()
            .map(|(id, vector)| (id.clone(), (**vector).clone()))
            .collect()
    }

    /// How many vectors are loaded for one kind (no cloning).
    pub fn len(&self, kind: EmbeddingKind) -> usize {
        match self.inner.lock() {
            Ok(guard) => Self::channel(&guard, kind).vectors.len(),
            Err(_) => 0,
        }
    }

    pub fn is_empty(&self, kind: EmbeddingKind) -> bool {
        self.len(kind) == 0
    }

    /// One image's stored vector, if it has been indexed for this kind.
    pub fn get_vector(&self, kind: EmbeddingKind, image_id: &str) -> Option<Arc<Vec<f32>>> {
        let guard = self.inner.lock().ok()?;
        Self::channel(&guard, kind)
            .vectors
            .get(image_id)
            .map(Arc::clone)
    }

    pub fn query_embedding(&self, key: &str) -> Option<Arc<Vec<f32>>> {
        let guard = self.inner.lock().ok()?;
        guard
            .queries
            .get(key)
            .filter(|(at, _)| at.elapsed() < QUERY_TTL)
            .map(|(_, vector)| Arc::clone(vector))
    }

    pub fn store_query_embedding(&self, key: String, vector: Vec<f32>) {
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        if guard.queries.len() >= MAX_QUERY_ENTRIES {
            guard.queries.retain(|_, (at, _)| at.elapsed() < QUERY_TTL);
            if guard.queries.len() >= MAX_QUERY_ENTRIES {
                guard.queries.clear();
            }
        }
        guard
            .queries
            .insert(key, (Instant::now(), Arc::new(vector)));
    }

    pub fn rerank_result(&self, key: &str) -> Option<Vec<(usize, f32)>> {
        let guard = self.inner.lock().ok()?;
        guard
            .reranks
            .get(key)
            .filter(|(at, _)| at.elapsed() < RERANK_TTL)
            .map(|(_, hits)| hits.clone())
    }

    pub fn store_rerank_result(&self, key: String, hits: Vec<(usize, f32)>) {
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        if guard.reranks.len() >= MAX_RERANK_ENTRIES {
            guard.reranks.retain(|_, (at, _)| at.elapsed() < RERANK_TTL);
            if guard.reranks.len() >= MAX_RERANK_ENTRIES {
                guard.reranks.clear();
            }
        }
        guard.reranks.insert(key, (Instant::now(), hits));
    }

    /// Mark one channel stale after the indexer wrote vectors.
    pub fn invalidate(&self, kind: EmbeddingKind) {
        if let Ok(mut guard) = self.inner.lock() {
            let cache = Self::channel_mut(&mut guard, kind);
            cache.loaded = false;
        }
    }

    /// Seed the cache from a test without touching SQLite.
    #[cfg(test)]
    pub fn put_for_test(&self, kind: EmbeddingKind, image_id: &str, vector: Vec<f32>) {
        let mut guard = self.inner.lock().expect("cache poisoned");
        let cache = Self::channel_mut(&mut guard, kind);
        cache.loaded = true;
        cache.vectors.insert(image_id.to_string(), Arc::new(vector));
    }

    fn channel(inner: &Inner, kind: EmbeddingKind) -> &KindCache {
        match kind {
            EmbeddingKind::Text => &inner.text,
            EmbeddingKind::Image => &inner.image,
        }
    }

    fn channel_mut(inner: &mut Inner, kind: EmbeddingKind) -> &mut KindCache {
        match kind {
            EmbeddingKind::Text => &mut inner.text,
            EmbeddingKind::Image => &mut inner.image,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blob_roundtrip_preserves_values() {
        let vector = vec![0.5f32, -1.25, 3.0];
        let blob = to_blob(&vector);
        assert_eq!(blob.len(), 12);
        assert_eq!(from_blob(&blob).unwrap(), vector);
    }

    #[test]
    fn blob_length_must_be_multiple_of_four() {
        assert!(from_blob(&[1, 2, 3]).is_err());
        assert!(from_blob(&[]).unwrap().is_empty());
    }

    #[test]
    fn normalize_makes_unit_vectors() {
        let mut vector = vec![3.0f32, 4.0];
        assert!(normalize(&mut vector));
        assert!((norm(&vector) - 1.0).abs() < 1e-6);
        assert!(!normalize(&mut [0.0f32, 0.0]));
    }

    #[test]
    fn cosine_orders_similarity() {
        let a = vec![1.0f32, 0.0];
        let b = vec![1.0f32, 0.0];
        let c = vec![0.0f32, 1.0];
        assert!((cosine(&a, &b) - 1.0).abs() < 1e-6);
        assert!(cosine(&a, &c).abs() < 1e-6);
        assert_eq!(cosine(&a, &[1.0, 0.0, 0.0]), 0.0);
    }

    #[test]
    fn rrf_is_monotonically_decreasing() {
        assert!(rrf(1) > rrf(2));
        assert!(rrf(2) > rrf(200));
        assert!((rrf(1) - 1.0 / 61.0).abs() < 1e-12);
    }

    #[test]
    fn top_k_returns_best_first_for_the_loaded_kind() {
        let cache = EmbeddingCache::new();
        {
            let mut guard = cache.inner.lock().unwrap();
            let text = &mut guard.text;
            text.loaded = true;
            text.vectors
                .insert("close".into(), Arc::new(vec![1.0, 0.0]));
            text.vectors.insert("far".into(), Arc::new(vec![0.0, 1.0]));
            text.vectors.insert("mid".into(), Arc::new(vec![0.7, 0.7]));
        }
        let hits = cache.top_k(EmbeddingKind::Text, &[1.0, 0.0], 2);
        assert_eq!(hits[0].0, "close");
        assert_eq!(hits[1].0, "mid");
        assert!(cache.top_k(EmbeddingKind::Image, &[1.0, 0.0], 2).is_empty());
    }
}
