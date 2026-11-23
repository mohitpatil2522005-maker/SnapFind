---
title: "Face search (local YuNet + SFace)"
description: "How SnapFind finds every photo of a person: local detection, 128-d descriptors, People clustering, IPC and privacy model"
status: implemented
last_updated: 2026-11-23
tags: [face-search, onnx, yunet, sface, people, privacy, sqlite]
---

# Face search — "show me every photo of this person"

## What it does

| Piece                 | Behaviour                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Face chips**        | Photo detail shows one chip per detected face; a chip is a CSS crop of the original photo (no files are written). |
| **Same person**       | Pressing a chip searches every indexed photo whose face descriptor is close enough.                               |
| **People**            | Faces are clustered into people; each person has a cover face, a photo count and an editable name.                |
| **Opt-in**            | `face_search_enabled` defaults to `false`. Nothing is analysed until the user turns it on.                        |
| **Delete face index** | Removes faces, scans, people and names. Library photos are never touched.                                         |

Face templates are biometric data, so the whole pipeline is local: models are
downloaded once to the app data folder, inference runs in the webview, and
descriptors are stored in the local SQLite file. Nothing is uploaded, ever.

## Models (both commercial-safe)

| Model | File                                                 | Licence    | Role                                         |
| ----- | ---------------------------------------------------- | ---------- | -------------------------------------------- |
| YuNet | `face_detection_yunet_2023mar.onnx` (232,589 B)      | MIT        | Box + 5 landmarks, 640×640 input             |
| SFace | `face_recognition_sface_2021dec.onnx` (38,696,353 B) | Apache-2.0 | 128-d descriptor from a 112×112 aligned crop |

Source: [OpenCV Zoo](https://github.com/opencv/opencv_zoo). `download_face_models`
fetches both files into `<app data>/models/face/` and verifies the byte count.
They are deliberately **not** in `MODEL_REGISTRY` (that downloader streams files
for Rust consumers; the webview needs the bytes instead).

Why the webview and not Rust: ONNX Runtime for Rust adds a native dependency the
app cannot build on every target, while `onnxruntime-web` runs on WebView2/WebKit
that Tauri already ships. Rust keeps the storage and the maths that must be
trusted (cosine search, clustering) in `src-tauri/src/db/faces.rs`.

## Pipeline

```
photo (downscaled JPEG from get_face_scan_source, long edge ≤ 1024 px)
  → resize 640×640 (bilinear, RGB, 0..255)          src/lib/faces/image.ts
  → YuNet  → cls/obj/bbox/kps per stride 8/16/32    src/lib/faces/yunet.ts
  → decode + NMS (score ≥ 0.6, IoU 0.3)             decodeYuNet()
  → 5 landmarks → similarity transform → 112×112    src/lib/faces/align.ts
  → SFace → 128 floats → L2 normalise               src/lib/faces/engine.ts
  → save_face_scan (one row per face, normalised box)
```

- **Per photo**: at most 12 faces (largest first).
- **Alignment**: Umeyama similarity transform onto the ArcFace reference points
  `(38.29, 51.70) (73.53, 51.50) (56.03, 71.74) (41.55, 92.37) (70.73, 92.20)`,
  then a bilinear warp — the same crop `cv2.FaceRecognizerSF.alignCrop` produces.
- **Normalisation**: `(x − 127.5) / 128`, RGB, NCHW.
- **Similarity**: cosine of two normalised descriptors.

Everything pure (decode, transform, warp, blob layout, cosine) is unit-tested
without a model file: `src/lib/faces/*.test.ts`.

## Storage (migration 006, `CURRENT_VERSION = 6`)

| Table                 | Purpose                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| `face_scans`          | `image_id` PK → `faces_found`, `model`, `scanned_at`. Marks a photo as analysed, even when no face was found. |
| `faces`               | `id`, `image_id`, normalised `x/y/w/h`, `det_score`, `embedding` (BLOB, f32 LE), `dims`, `model`              |
| `face_people`         | `id`, `name` (NULL until named), `cover_face_id`, `kind` (`auto` \| `manual`)                                 |
| `face_person_members` | `person_id`, `face_id`, `similarity`                                                                          |

Settings: `face_search_enabled = 'false'`, `face_person_threshold = '0.36'`
(clamped to 0.20–0.70).

Clustering is greedy over a similarity-ordered face list (same pattern as
`db/groups.rs`): a face joins an existing person when the cosine to that person's
centroid is ≥ threshold; otherwise it starts a new person. People with fewer than
two faces are not shown (one-off faces are noise). `rebuild_people` keeps the
names users gave — it matches new clusters to the old people by member overlap,
never touches `kind = 'manual'` rows unless the cluster matched them, and only
deletes auto people that lost every member.

## IPC

| Command                     | Arguments                           | Returns                                                  |
| --------------------------- | ----------------------------------- | -------------------------------------------------------- |
| `face_models_status`        | —                                   | `FaceModelsStatus` (per-file bytes, licence, ready flag) |
| `download_face_models`      | —                                   | `FaceModelsStatus` (emits `face-model-progress`)         |
| `read_face_model`           | `{ kind: 'yunet' \| 'sface' }`      | raw ONNX bytes (`ArrayBuffer`)                           |
| `get_face_status`           | —                                   | `FaceStatus` (enabled, threshold, totals, pending)       |
| `set_face_search_enabled`   | `{ enabled }`                       | `FaceStatus`                                             |
| `list_images_for_face_scan` | `{ limit? }`                        | `ImageRecord[]` (never analysed)                         |
| `get_face_scan_source`      | `{ id }`                            | data URL of a ≤ 1024 px JPEG (decode runs off-thread)    |
| `save_face_scan`            | `{ imageId, faces: NewFace[] }`     | `string[]` face ids                                      |
| `get_image_faces`           | `{ imageId }`                       | `FaceBox[]`                                              |
| `search_by_face`            | `{ embedding, threshold?, limit? }` | `FaceMatch[]` (best face per photo)                      |
| `search_by_face_id`         | `{ faceId, threshold?, limit? }`    | `FaceMatch[]`                                            |
| `rebuild_face_people`       | —                                   | `PeopleReport`                                           |
| `list_face_people`          | —                                   | `FacePerson[]` (cover box included)                      |
| `get_face_person_images`    | `{ personId, limit?, offset? }`     | `ImageRecord[]`                                          |
| `rename_face_person`        | `{ personId, name }`                | `void` (trimmed, ≤ 60 chars, `kind = 'manual'`)          |
| `delete_face_person`        | `{ personId }`                      | `void` (members stay indexed)                            |
| `clear_face_index`          | —                                   | `FaceStatus` (photos untouched)                          |
| `list_face_overview`        | `{ limit?, offset? }`               | `{ image, faces }[]`                                     |

Typed wrappers: `src/tauri/commands.ts`. Event wrapper:
`listenFaceModelProgress` in `src/tauri/events.ts`.

## Frontend

| File                                 | Role                                                           |
| ------------------------------------ | -------------------------------------------------------------- |
| `src/lib/faces/engine.ts`            | ONNX Runtime Web sessions, WASM asset wiring, detect + embed   |
| `src/lib/faces/yunet.ts`             | tensor → face boxes (anchors, sigmoid, NMS)                    |
| `src/lib/faces/align.ts`             | similarity transform, affine inverse, bilinear warp            |
| `src/lib/faces/image.ts`             | data URL → RGBA, RGBA → NCHW blobs                             |
| `src/state/faces.ts`                 | indexer loop, People, search, rename/delete, index wipe        |
| `src/components/faces/FacesView.tsx` | People & faces page (switch, models, indexer, people, results) |
| `src/components/settings/windows/FaceSearchWindow.tsx` | Settings → Face search (switch, download / load / unload, index, threshold, delete) |
| `src/components/faces/FaceChips.tsx` | face strip inside photo detail                                 |
| `src/components/faces/FaceThumb.tsx` | CSS face crop from the original photo                          |

The indexer walks `list_images_for_face_scan(24)` batches and stops when a batch
is empty, when every photo in a batch failed, or when the user presses Stop. A
photo that cannot be decoded is remembered for the session, so the loop cannot
spin on it.

Batch work is pipelined with **two** workers: while YuNet/SFace run on one photo,
the next photo's downscaled JPEG is already being decoded on the Rust side and
transferred. Inference itself stays serialised — ONNX Runtime Web runs on one
thread here, so overlapping inferences would only add memory pressure. Before
this, the scanner fed `get_image_data_url` (the untouched original) into the
webview: a 4K screenshot is 20–40 MB once base64-encoded, and decoding it for
every photo dominated the run.

## Settings surface (`#/settings/faces`)

| Row                | What the user can do                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| Search by face     | The opt-in switch (off by default), plus the privacy note. Turning it off unloads the ONNX sessions.  |
| Model engine       | Download both files (~39 MB, explicit click only), then **Load** / **Unload**; per-file state is shown. |
| Face index         | Analysed / pending counters, progress, Analyse/Stop, Re-group.                                       |
| Same-person strictness | 0.20–0.70 slider; applying re-clusters the People list.                                          |
| Delete face index  | Two-step confirm; wipes templates, scans and names.                                                   |

Loading rules: an installed model is **loaded automatically** at app start and
whenever the People view opens (`autoLoadFaceEngine`), so a restart needs no trip
to Settings. Nothing is ever downloaded automatically — the two `.onnx` files
remain an explicit action because they are the only network call the feature
makes and the index is biometric data. The settings window shows the same files
with **Load models / Unload** but does not build a second engine on its own:
every webview holds its own ONNX sessions (~40 MB), so the library window owns
the one that stays warm.

## Wiring notes

- `onnxruntime-web` (WASM execution provider only) is bundled; the `.wasm` and
  loader `.mjs` are Vite assets (`?url`), so the app needs no CDN and no WASM
  binary in Git.
- `numThreads = 1`: threads need `SharedArrayBuffer`/cross-origin isolation,
  which a Tauri webview does not provide.
- The "People" button in the header swaps the library grid for `FacesView`, like
  the existing Photo groups button.

## Privacy & safety

- Opt-in; off by default; index can be deleted at any time.
- No network calls beyond the one-time model download from `github.com`.
- Originals are only read (the scanner uses the transient downscaled JPEG from
  `get_face_scan_source`); no file is written next to them, and no crop images
  are stored — the UI crops with CSS.
- Face search never affects copy/import/OCR behaviour.

## Known limits

- The models need internet once; the download starts only from an explicit
  button (Settings → Face search or the People view), never in the background.
- Single-threaded WASM: roughly 0.3–1.5 s per photo depending on resolution and
  CPU; a 10k-photo library takes a while, which is why the scan is resumable.
- Profiles (side faces), heavy occlusion and very small faces can be missed;
  YuNet's own confidence threshold of 0.6 is used unchanged.
- Threshold 0.36 is the SFace/OpenCV default; lower it for stricter "different
  people" separation, raise it to group more photos into one person.

## Verification

```
cd SnapFind
npm run typecheck && npx eslint . --max-warnings=0 && npx vitest run && npm run build
```

Rust (`cargo check` / `cargo test` / `cargo fmt`) was **not** run in the sandbox
that produced this document — no Rust toolchain is available there. The Rust side
(migration 006, `db/faces.rs`, `commands/faces.rs`) is reviewed by reading only and
must be compiled on a machine with `cargo` before release.
