---
title: "Photo Management (upload, modes, gallery, copy, history)"
description: "Implementation reference for SnapFind's photo-management features: file upload, search channels, paged gallery, copy-to-folder, copy history"
status: implemented
last_updated: 2026-11-23
tags: [photo-management, upload, search, gallery, copy, ipc, ui]
---

# Photo Management

Covers six user-facing abilities added on top of the OCR search core:

1. Add photos to the library (**upload**).
2. Search by **visual content, written text or file name** (search modes).
3. Browse **all photos** in a paged thumbnail grid.
4. **Copy** selected photos to any folder, `C:` included.
5. Copy **originals**, leaving the source untouched.
6. Manage **search history** (recent list, per-entry delete, clear all).
7. From one photo, split the look-alike matches into **one folder per group**.
8. Browse a **pendrive, another drive or any folder** read-only and view those
   photos without importing them.

## Table of contents

- [Upload](#upload)
- [Search modes](#search-modes)
- [All-photos gallery](#all-photos-gallery)
- [Copying photos](#copying-photos)
- [Search history](#search-history)
- [IPC contract](#ipc-contract)
- [Permission and safety model](#permission-and-safety-model)

## Upload

- Frontend: **Add photos** in the header (`App.tsx`, test id `add-photos`) opens
  `@tauri-apps/plugin-dialog` with `multiple: true` and image filters, then calls
  `import_files` with the returned paths.
- Backend: `commands::images::import_files` accepts files _and_ folders, expands
  folders with `walkdir`, de-duplicates by canonical path, and runs the same
  pipeline as `import_folder` (hash → probe/EXIF → insert → thumbnail → OCR/visual
  queue). Progress is emitted as `index-progress` events.
- Library rows are **indexes, not copies**: `images.file_path` keeps pointing at
  the original file, which is never moved or rewritten.

## Search modes

`SearchMode` (`src-tauri/src/db/search_models.rs`) picks which channels a query may
use. It travels on `SearchQuery.mode` (`"all" | "text" | "filename" | "visual"`,
serde default `all`), so old clients keep working.

| Mode            | Channels                                                                        | Notes                                                      |
| --------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `all` (default) | FTS5 OCR text + file name + meaning (text embedding) + visual (image embedding) | hybrid RRF fusion, then optional Jina rerank               |
| `text`          | FTS5 OCR text + meaning                                                         | for "what is written in the picture"                       |
| `filename`      | `file_path` token match only                                                    | works before OCR has run; never reranked                   |
| `visual`        | image-space embedding of the query text                                         | universe is `images`, so photos without OCR are searchable |

- `filename_channel` requires **every** query token to appear at the start of a
  word in `file_path` (case-insensitive; path separators and `_`, `-`, `.`, `,`,
  `(` are treated as word boundaries). The token may be a prefix of that word
  ("pass" matches "password.png"), but it must not match inside a word — the
  plain substring test it replaced matched "or" inside "password.png", so a
  literal search for an FTS5 keyword returned files it never mentioned. It
  applies the same filter predicates as the other channels and returns the
  newest `CHANNEL_WINDOW` (200) rows.
- Fuse weights: lexical 1.0, text 1.0, visual 0.8, filename 1.2 — an exact file-name
  hit beats a text-only match.
- Results are fetched with `LEFT JOIN ocr_results`, so a photo with no OCR row still
  returns a row (`engine = ''`, `confidence = 0`, `full_text = ''`).
- `visual` mode builds its allowed universe from `images` (`allowed_ids(..., require_ocr = false)`);
  every other mode keeps the OCR join so ranking stays comparable to earlier releases.
- UI: channel chips above the search field (`role="radiogroup"`, test ids
  `search-mode-{mode}`); changing the channel re-runs the current query.

## All-photos gallery

- `list_images(limit, offset)` is paged; `state/images.ts` keeps `items`, `hasMore`
  and `loadingMore`, appending each page (`LIBRARY_PAGE_SIZE = 100`) and de-duplicating
  by id. `ImageGrid` renders a **Load more** button while `hasMore` is true.
- Thumbnails stay lazy (`IntersectionObserver`, `get_thumbnail` data URLs).
- Every card can be selected with a checkbox (`selectedIds` + `onToggleSelect`);
  `PhotoSelectionBar` shows the count, **Select all**, **Clear** and **Copy photos**.
  Selection is per loaded page and clears after a successful copy.

## Copying photos

`commands::images::copy_images(ids, destination, overwrite, allow_system_dirs)`
returns a `CopyReport` rather than erroring on system destinations:

| Field                    | Meaning                                                                      |
| ------------------------ | ---------------------------------------------------------------------------- |
| `copied[]`               | `image_id`, `source_path`, `destination_path`, `renamed`, `source_unchanged` |
| `failed[]` / `skipped[]` | `image_id`, `source_path`, `reason`, `detail`                                |
| `requires_confirmation`  | `true` → nothing was copied, ask the user first                              |
| `restricted_reason`      | `drive_root` or `system_directory`                                           |

Rules:

- Only **reads** the source. After each copy the source size + mtime are re-checked
  and reported as `source_unchanged`; the library row is never modified.
- The destination must already exist (the native folder picker produces it).
- Name collisions: `overwrite = false` (default) appends ` (1)`, ` (2)`, … before the
  extension; `overwrite = true` replaces the file at the user's explicit request.
- Every copy is size-verified; a partial copy is deleted and reported as
  `size_mismatch`.
- A photo already living in the destination folder is reported as `skipped`
  (`already_in_destination`).
- Destination checks: filesystem/drive roots (`C:\`, `/`) and the top-level system
  folders (`Windows`, `Program Files`, `ProgramData`, `$Recycle.Bin`, … on Windows;
  `/etc`, `/usr`, `/bin`, … on Unix) require `allow_system_dirs = true`. The dialog
  asks for confirmation (`role="alertdialog"`) and retries with the flag.
- Failure reasons are stable codes (`missing_photo`, `missing_source`,
  `already_in_destination`, `copy_failed`, `size_mismatch`, `folder_failed`)
  localized via `copy.reason.*`.

## Copy look-alike groups into folders

The one-photo workflow: **Search with image** → **Copy into folders…** in the
results header.

1. `plan_similar_folders(image_ids)` is a **dry run**: it loads the image
   embeddings, runs the same greedy seed/centroid clustering (and threshold) as
   the virtual photo groups, and returns `folders: [{ name, imageIds }]`.
   Clusters smaller than two photos, plus photos with no embedding, go to a
   final `Other photos` folder so nothing is silently dropped. Nothing is
   written to disk.
2. The dialog previews the folders and their counts (threshold shown as a
   percentage), then the user picks a top folder.
3. `copy_image_groups(groups, destination, overwrite, allow_system_dirs)` creates
   `<destination>/<Group n>/` for each group and copies the originals with the
   same per-file safety as `copy_images` (size verification, ` (1)` names,
   `source_unchanged`, no clobbering). Folder names are sanitized (no
   separators or reserved Windows device names) and made unique.
4. System destinations behave exactly like single-folder copies: the first call
   returns `requires_confirmation`, the UI asks, then retries with
   `allow_system_dirs = true`.
5. Per-folder results come back in `folders[]` (`copied` / `failed` / `skipped`)
   and are summarized in the dialog.

This keeps the "alag alag" intent: every look-alike cluster gets its own folder
under one top-level destination, and the originals never move.

## Photos on this PC (pendrive / any folder)

`commands/external.rs` is a read-only window onto photos that live outside the
library. Nothing is indexed until the user presses an add action.

- `list_photo_locations` returns browsable places, pendrives first: removable
  mounts (`/media/*`, `/run/media/*`, `/Volumes/*`, `/mnt/*` on Linux/macOS;
  drive letters such as `E:\` on Windows), then `Pictures` / `Desktop` /
  `Downloads`.
- `list_external_images(folder, limit, offset)` lists one folder: sub-folders for
  navigation plus up to 500 images (default 200) sorted by name, with
  `total` for the real count. Hidden entries, `$RECYCLE.BIN`,
  `System Volume Information`, `lost+found` and other system folders are skipped.
  Non-image files are ignored. A file path is rejected (`invalid_input`).
- `get_external_thumbnail(path)` → 256px JPEG data URL; `get_external_data_url(path)`
  → full-size data URL. Both validate the extension, refuse files over 60 MB to
  decode / 40 MB for a preview, and read only.
- UI (`components/library/ExternalBrowser.tsx`, header button “Photos on this
  PC”): place chips, folder chips, breadcrumb + Up, lazy thumbnail grid, and a
  preview with three actions — **Search by this photo** (visual query over the
  library), **Add to library** (one file), **Add this folder to library**
  (recursive, via `import_files`). Copying photos _to_ a pendrive is the normal
  copy flow: the native folder picker lists mounted drives, so `E:\` can be a
  destination just like `C:\`.
- `list_drives` (`commands/images.rs`) returns every mounted drive with total and
  free space and an `is_removable` flag. `components/library/PendriveBrowser.tsx`
  renders it as a compact list (usage bar, "8.0 GB free of 32.0 GB"), and the
  photo browser embeds it in a collapsed **Removable drives & free space**
  section (`<details data-testid="external-drives-panel">`) so there is still
  only one pendrive entry point in the header. From there **Open photos** jumps
  the browser to that drive and **Use for copy** sends the photos ticked in the
  library straight to it. It has no header button of its own — this replaces the
  separate removable-drives button that arrived with the pendrive branch.

## Search history

- `state/search.ts` stores up to 8 recent queries in Legend-State and mirrors them to
  `localStorage["snapfind.recent-searches"]`, so history survives a restart.
- `forgetQuery(query)` (per-entry ✕ inside the field) and `clearRecent()` (Clear all
  in the dropdown) update both copies; an empty list removes the storage key.
- History is purely local convenience data: write failures are ignored.

## IPC contract

| Command                                                                                  | Arguments                                             | Returns                                                      |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------ |
| `search_images`                                                                          | `{ query: SearchQuery }` (`mode` optional)            | `SearchPage`                                                 |
| `import_files`                                                                           | `{ paths: string[] }`                                 | `ImportReport`                                               |
| `copy_images`                                                                            | `{ ids, destination, overwrite, allowSystemDirs }`    | `CopyReport`                                                 |
| `plan_similar_folders`                                                                   | `{ imageIds }`                                        | `SimilarFoldersPlan` (dry run)                               |
| `copy_image_groups`                                                                      | `{ groups, destination, overwrite, allowSystemDirs }` | `CopyGroupsReport`                                           |
| `list_photo_locations`                                                                   | —                                                     | `PhotoLocation[]` (drives, removable media, picture folders) |
| `list_external_images`                                                                   | `{ folder, limit?, offset? }`                         | `ExternalListing` (read-only)                                |
| `get_external_thumbnail`                                                                 | `{ path }`                                            | data URL (256px JPEG)                                        |
| `get_external_data_url`                                                                  | `{ path }`                                            | data URL (full size)                                         |
| `list_images`                                                                            | `{ limit, offset }`                                   | `ImageRecord[]`                                              |
| `face_models_status`                                                                     | —                                                     | `FaceModelsStatus` (SCRFD + ArcFace on disk?)                  |
| `download_face_models`                                                                   | —                                                     | `FaceModelsStatus` (≈39 MB, emits `face-model-progress`)     |
| `read_face_model`                                                                        | `{ kind }`                                            | raw ONNX bytes for the webview                               |
| `get_face_status` / `set_face_search_enabled`                                            | `{ enabled }`                                         | `FaceStatus`                                                 |
| `list_images_for_face_scan` / `save_face_scan`                                           | `{ limit? }` / `{ imageId, faces }`                   | pending photos / stored face ids                             |
| `get_image_faces` / `search_by_face` / `search_by_face_id`                               | see `docs/face-search.md`                             | faces, `FaceMatch[]`                                         |
| `rebuild_face_people` / `list_face_people` / `rename_face_person` / `delete_face_person` | —                                                     | People clustering and naming                                 |
| `clear_face_index`                                                                       | —                                                     | wipes faces/people; photos untouched                         |

Typed wrappers live in `src/tauri/commands.ts`; mirrored types in
`src/lib/db/types.ts`. Registered in `src-tauri/src/lib.rs`.

## Permission and safety model

- No new Tauri capability: upload uses `dialog:default` (already allow-listed) and
  indexing; copy and pendrive browsing use standard Rust filesystem APIs inside
  the app process. Browsing is read-only: no file operation ever writes to the
  external device.
- The app never deletes or rewrites an original. Copy is the only write path, and
  only into a folder the user picked.
- System-level destinations are gated behind an explicit confirmation, and write
  failures (permissions, read-only volumes) come back as per-file `copy_failed`
  entries instead of aborting the batch.
