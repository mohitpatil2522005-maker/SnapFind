# Search subsystem — integration notes

This subsystem was implemented in isolation because another work stream owns
the shared DB foundation. It deliberately does **not** modify `lib.rs`,
`Cargo.toml`, `db/mod.rs`, `db/models.rs`, or the migration files.

## Files owned by this subsystem

| File | Purpose |
|------|---------|
| `src-tauri/src/db/search.rs` | FTS5 query builder, ranking, filters, snippets, pagination, `SearchState`, unit tests |
| `src-tauri/src/db/search_models.rs` | Request/response types and `SearchError` |
| `src-tauri/src/commands/search.rs` | Tauri commands |

## Integration steps (for whoever owns `lib.rs` / `Cargo.toml`)

1. Add the `rusqlite` and `thiserror` dependencies if the foundation has not
   already done so:
   ```toml
   rusqlite = { version = "0.32", features = ["bundled"] }
   thiserror = "2"
   ```
2. Declare the modules:
   ```rust
   pub mod search;          // in src-tauri/src/db/mod.rs
   pub mod search_models;   // in src-tauri/src/db/mod.rs
   mod commands;            // in src-tauri/src/lib.rs (if not already present)
   pub mod search;          // in src-tauri/src/commands/mod.rs
   ```
3. Manage the state in `lib.rs` `setup`, using the **same** connection the rest
   of the app uses (the search tables are created by the existing migration
   `001_core.sql`):
   ```rust
   app.manage(db::search::SearchState { db: Mutex::new(conn) });
   ```
   If you already manage a `AppState`-style struct with the connection, change
   `SearchState` in `db/search.rs` to a type alias / wrapper around it instead
   of managing a second connection.
4. Register the commands:
   ```rust
   .invoke_handler(tauri::generate_handler![
       commands::search::search_images,
       commands::search::list_search_folders,
       commands::search::rebuild_search_index,
   ])
   ```

## IPC contract

`search_images(query)` — `query` is camelCase JSON:

```ts
type SearchQuery = {
  text: string;
  filters?: {
    dateFrom?: number | null;   // Unix ms
    dateTo?: number | null;
    folder?: string | null;     // exact folder match
    confidenceMin?: number | null; // 0.0–1.0
    source?: string | null;
  };
  limit?: number;     // default 50, clamped to 1–200
  cursor?: { score: number; createdAt: number; imageId: string } | null;
};
```

Returns `SearchPage { results, nextCursor, query }`. Each `SearchResult`
contains `imageId`, `filePath`, `thumbnailPath`, `folder`, `source`,
`createdAt`, `engine`, `confidence`, `score`, `snippet` (with `<mark>` tags)
and `fullText`. Pass `nextCursor` back unchanged to fetch the next page;
`nextCursor === null` means the last page.

Other commands: `list_search_folders()` → `FolderInfo[]`;
`rebuild_search_index()` → `void`.

## Behavior notes

- Bare words become FTS5 **prefix** queries (`invoi` matches `invoice`).
- Double-quoted phrases are exact; an exact phrase boosts rank by 50.
- All terms are ANDed. FTS5 operators in user input (`OR`, `NEAR`, `-`, `*`,
  quotes) are escaped, so they cannot break the query.
- Score = exact phrase (50) + multi-term (30) + recent-7-days (10) +
  screenshot folder (15) + confidence×5 − bm25×5.
- Soft-deleted images (`is_deleted = 1`) are always excluded.
- The FTS index is external-content over `ocr_results`; triggers in
  `001_core.sql` keep it in sync. `rebuild_search_index()` repairs it.
- Verification: `cd src-tauri && cargo test db::search` (not run here — no
  Rust toolchain installed in this environment).
