---
title: "Visual model: search with an image + SnapFind-only photo groups"
description: "How image-as-query visual search and virtual photo groups work (frontend, IPC, SQLite)"
status: implemented
last_updated: 2026-11-23
tags: [visual-search, jina, grouping, ipc, sqlite, settings]
---

# Visual model: search with an image + SnapFind-only photo groups

Two user-facing features sit on top of the visual (image) embedding channel that
`docs/semantic-search-jina.md` already fills in. Nothing here needs a new ML
model: both features rank the `image_embeddings` vectors the Jina indexer
produces.

## 1. Search with an image (image as query)

| Piece | Where |
|-------|-------|
| File picker | `src/components/search/SearchBar.tsx` → `Search with image` button → `@tauri-apps/plugin-dialog` |
| State | `src/state/search.ts` (`visualSearch$`, `searchWithImageFile`, `searchWithLibraryImage`) |
| UI | `src/components/search/VisualResults.tsx` (exact badge, `N% similar`, unindexed hint) |
| IPC | `search_by_image`, `search_similar_images` |
| Backend | `src-tauri/src/commands/visual.rs` → `rank_library` |

Flow:

1. The picked file is decoded, downscaled to 448 px and encoded as a JPEG data URL
   (`query_image_data_url`).
2. `jina::client::embed_query_image` embeds that image with the omni model in the
   **query** task, i.e. in the same 256-dim space as the stored image vectors.
   The query image is uploaded to Jina once; this is disclosed in the settings
   copy.
3. `EmbeddingCache::top_k` ranks the library. Each hit is joined with its
   `images` row through `db::queries::get_images`.
4. A hit is flagged `exact` when its SHA-256 matches the query file
   (`utils::hash::sha256_bytes`) **or** cosine similarity ≥ 0.995. Exact hits are
   pinned first, then the rest by similarity.
5. `search_similar_images` skips steps 1–2 by reusing an imported image's stored
   vector ("Find similar" in the image detail dialog).

Failure modes are explicit, never silent: no API key → "Image search needs a Jina
API key…"; empty visual index → "The visual index is empty…"; an image that has
not been embedded yet → "This image has no visual embedding yet…".

## 2. Photo groups (virtual folders, SnapFind-only)

Groups are *not* filesystem folders. They never move, copy or rename a file —
membership lives in SQLite and is only ever rendered inside SnapFind, which is
why the UI asks the user to name each folder instead of inventing opaque labels.

### Schema (migration 005)

| Table | Columns |
|-------|---------|
| `image_groups` | `id`, `name`, `kind` (`visual` \| `manual`), `seed_image_id`, `created_at`, `updated_at` |
| `image_group_members` | `group_id`, `image_id`, `similarity` (null for manual adds), `added_at` |

Settings: `visual_grouping_enabled` (`false`), `visual_group_threshold` (`0.80`).

### Clustering

`src-tauri/src/db/groups.rs`:

- deterministic greedy seed + centroid pass over unit vectors, cosine similarity;
- a cluster needs ≥ 2 images (`MIN_GROUP_SIZE`), so a lone screenshot never
  becomes a one-item folder;
- the threshold is clamped to 0.55–0.99 and exposed as a slider in Settings →
  Visual search;
- a rebuild re-uses the group whose `seed_image_id` matches, so **names the user
  gave are kept**; `manual` groups are never touched;
- groups that disappeared from the new clustering are deleted (members cascade).

### IPC

| Command | Purpose |
|---------|---------|
| `get_image_groups` | group list with member count + cover image |
| `get_group_images` | member records for the group view (one round trip) |
| `get_group_members` / `get_image_groups_for_image` | membership lookups |
| `rebuild_image_groups` | re-cluster from the visual index |
| `create_image_group` / `rename_image_group` / `delete_image_group` | folder naming |
| `add_image_to_group` / `remove_image_from_group` | manual membership |
| `image_group_similarity` | similarity of one image to a group's cover |

Types are mirrored in `src/lib/db/types.ts` and wrapped in
`src/tauri/commands.ts`; the hooks are `src/hooks/use-groups.ts` and the UI is
`src/components/groups/GroupsPanel.tsx` +
`src/components/groups/GroupNameDialog.tsx` (reached from the header's
**Photo groups** button).

## 3. Header: theme and Settings are separate controls

The screenshot bug was one icon doing double duty. The header now renders:

- a **theme** button (`data-testid="theme-toggle"`, `aria-pressed`, sun/moon plus
  the target mode as its label) that only calls `toggleTheme()`;
- a **Settings** button (`data-testid="open-settings"`, gear plus the word
  "Settings") that only calls `openSettingsWindow('hub')`;
- a divider between the capture/import actions and those two controls.

Settings → General also exposes an Appearance row (System / Light / Dark) so the
theme is reachable without the header button. `useTheme().setTheme` is shared by
both entry points and still persists `settings.theme`.

## 4. Limits / follow-ups

- Faces are not detected explicitly: grouping uses visual similarity of the whole
  image. Same-person photos usually cluster, but a portrait + a distant shot of
  the same person may not. A dedicated face-embedding model is future work.
- Grouping and image search require the user's own Jina key; there is no offline
  fallback (the CLIP model card in Settings is independent).
- The query image is uploaded to Jina; the settings copy says so, and the
  thumbnail-only index policy is unchanged.
