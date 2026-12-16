# QR Sharing Integration (AlterSend → SnapFind)

**Status:** implementation in progress — this document describes the design as built, not a shipped feature.
**Evidence date:** 2026-12-01
**License:** Apache-2.0 (vendored upstream, see [Provenance / Licensing](#provenance--licensing))

---

## 1. Summary

SnapFind gains QR-code-based local file sharing by running **AlterSend's transfer core
as a Node.js sidecar** and bridging it to the Tauri UI over NDJSON on stdin/stdout.
The sender hosts a session, the receiver joins with a 64-hex join code (encoded as a
QR code), and files move peer-to-peer over the Hyperswarm DHT with Noise-encrypted,
mutually authenticated streams.

### Why a Node sidecar instead of a Rust reimplementation

| Option | Cost / risk |
| --- | --- |
| Reimplement the P2P stack in Rust | Months of work: Hyperswarm DHT (Kademlia, UDP), Protomux multiplexing, topic-auth v2 handshake, the drive wire protocol, and resume logic would all have to be rebuilt and re-audited. High risk of subtle protocol drift against the reference implementation. |
| Node.js sidecar (chosen) | Keeps the mature AlterSend implementation intact. The transfer core is pure TypeScript, so the *protocol* work is near zero. The cost is concentrated in one place: the **Bare-runtime dependency of the worklet** and its transitive native addons (see [Risks](#9-risks-and-open-questions)). |

The worklet in AlterSend is **Bare-runtime-only** (`Bare.IPC`, `Bare.argv`, `Bare.exit`,
`bare-process`, `bare-os`, `bare-fs`, plus side-effect imports of
bare-buffer/crypto/dns/tcp/tls/zlib; `bare-rpc` for the RPC layer). Running it under
plain Node 20 therefore requires a small port layer plus native-addon compatibility work —
this is the dominant cost and the main unresolved risk.

---

## 2. Upstream: AlterSend

| Item | Value |
| --- | --- |
| Repository | `https://github.com/denislupookov/altersend.git` |
| Clone location | None required — sources **and** the in-repo provenance record (`README.md`, `LICENSE`, `NOTICE`) live together under `SnapFind/sidecar/src/vendor/` (not a submodule) |
| Version | 2.1.0 |
| Commit | `8ce6743a609c3230df577c8a004e830a2634313e` |
| License | Apache-2.0 |
| Layout | npm-workspaces monorepo: `apps/{desktop,mobile,web}`, `packages/{core,drive,domain,components,locales}` |

### Networking model

- **P2P discovery:** Hyperswarm DHT (Kademlia over UDP), encrypted with the Noise
  protocol via `@hyperswarm/secret-stream`.
- **Multiplexing:** Protomux carries a control channel and a drive channel.
- **Hashing:** BLAKE2b via `hypercore-crypto`.
- **Join code:** random 32 bytes, hex-encoded to **64 characters**. The QR code encodes
  `altersend://join/<topic>`. The DHT only ever sees `discoveryKey(topic)` (a hash);
  the raw code is used solely for mutual proof-of-knowledge.
- **Topic auth v2:** each side sends a nonce challenge; the other replies with
  `topicProof(joinCode, nonce, handshakeHash, role)` — a BLAKE2b hash over a context
  string, a role tag, the code, the Noise handshake hash, and the nonce. Handshake-hash
  binding prevents replay; the role tag prevents reflection. The sender serves files only
  to a proven receiver; the receiver accepts `transfer-start` / `transfer-ready` /
  `session-end` only from a proven sender.

### Drive wire protocol

`start {transferId,name,size,chunkSize}` → `need {indices}` → `<chunk> header{index}+bytes`
→ `complete {}` → `ack {savedTo}`; `cancel {reason?}` may be sent by either side.
Geometry-only validation (no content hashing). Resume is bitmap-based. Chunk size is
derived from file size:

| File size | Chunk size |
| --- | --- |
| < 1 MB | 64 KiB |
| < 100 MB | 256 KiB |
| < 10 GB | 1 MiB |
| ≥ 10 GB | 4 MiB |

A transfer is capped at **10,000 files**.

### Relay fallback

For symmetric NAT, a blind relay forwards already-encrypted UDX bytes. The relay list
comes from a signed DHT mutable record. **Out of scope for v1** (see [Out of scope](#10-out-of-scope)).

---

## 3. Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│ SnapFind — Tauri desktop app                                             │
│                                                                          │
│  React (React 19 + TS)                                                   │
│  ├─ src/components/qr/{QrSharingView,SendPanel,ReceivePanel,             │
│  │                     QRCodePanel,QRScannerDialog}.tsx                  │
│  ├─ src/state/qr.ts           Legend-State qr$ + actions                 │
│  ├─ src/tauri/commands.ts     invoke() wrappers                          │
│  └─ src/tauri/events.ts       listen("qr-share-event")                   │
│            │ invoke()                                                    │
│  Rust (Tauri commands, async)                                            │
│  ├─ qr_share_host / join / offer / download / disconnect / pause / status│
│  └─ src-tauri/src/qr/sidecar.rs — NDJSON bridge                          │
│            │ spawn child process (lazy), NDJSON over stdin/stdout        │
│  Node.js sidecar — SnapFind/sidecar/                                     │
│  ├─ src/index.ts               NDJSON protocol, --self-test              │
│  ├─ src/port/                  Bare shims (bare-fs → node:fs/promises,  │
│  │                             bare-os, bare-process, …)                 │
│  ├─ src/vendor/                vendored AlterSend core + packages/drive  │
│  └─ TransferOrchestrator (pure TS)                                       │
│            │ Hyperswarm DHT (Kademlia/UDP, Noise via secret-stream)      │
└────────────┼─────────────────────────────────────────────────────────────┘
             │ discoveryKey(topic) + encrypted UDX connections
┌────────────┴─────────────────────────────────────────────────────────────┐
│ Peer: another SnapFind instance (same sidecar stack)                     │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 4. How a share works

1. **Host.** The sender clicks Share in the QR view. The frontend calls `qr_share_host`;
   the Rust bridge sends `{"method":"host"}` to the sidecar. The sidecar generates a
   random 32-byte join code, hex-encodes it to 64 characters, and joins the Hyperswarm
   DHT on `discoveryKey(topic)`.
2. **QR code.** The frontend renders the join code with `qrcode` as
   `snapfind://join/<64-hex>` (SnapFind's own deep-link scheme, not `altersend://`).
3. **Join.** The receiver scans the QR (or pastes the code) and calls `qr_share_join`.
   The sidecar validates the topic (exactly 64 ASCII hex chars) and joins the same DHT
   topic.
4. **Mutual authentication (topic auth v2).** The two peers run the nonce-challenge
   handshake. Each proves knowledge of the join code with `topicProof(...)`, bound to
   the Noise handshake hash (anti-replay) and its role (anti-reflection). The connection
   itself is Noise-encrypted via `@hyperswarm/secret-stream`; the DHT never sees the raw
   code.
5. **Offer.** The sender picks files (filtered through
   `SUPPORTED_EXTENSIONS` — jpg, jpeg, png, webp, gif, bmp, tif, tiff; rejects are
   reported, never aborting the batch) and calls `qr_share_offer`. The receiver sees the
   offer and accepts.
6. **Transfer.** The drive protocol runs over Protomux: `start` → `need {indices}` →
   chunked sends → `complete` → `ack {savedTo}`. Downloads are resumable via the resume
   bitmap. Progress is emitted as sidecar `event` messages, forwarded by the Rust bridge
   to the webview as `qr-share-event`.
7. **Landing.** Files are written to the receiver's disk; the receiver's UI confirms the
   saved location (`savedTo`).

---

## 5. Repository layout

New or changed files (all paths relative to `SnapFind/` unless noted):

| Path | Purpose |
| --- | --- |
| `sidecar/src/vendor/README.md` | Upstream provenance record, **in-repo** (Apache-2.0 `LICENSE` + `NOTICE` + `README.md` sit beside it); pins v2.1.0, commit `8ce6743…`. Not a submodule. Moved here from the former top-level `altersend/` folder. |
| `sidecar/` | **New.** Node.js sidecar: vendored AlterSend core, `src/port/` Bare shims, NDJSON protocol in `src/index.ts`, `--self-test` flag, `dist/` build output, `VENDOR.md` recording every changed import line. |
| `src-tauri/src/qr/mod.rs` | Rust QR module: `Sidecar` (lazy spawn, NDJSON bridge, stdout reader task, 30 s per-request timeout, `std::sync::Mutex` shared state, `tracing` logging). |
| `src-tauri/src/qr/sidecar.rs` | Sidecar lifecycle + line dispatch (replies to oneshot senders, events via `app.emit("qr-share-event", …)`). |
| `src-tauri/src/commands/qr.rs` | The seven `qr_share_*` Tauri commands. |
| `src-tauri/src/lib.rs` | Command registration. |
| `src-tauri/tauri.conf.json` | `bundle.externalBin` (sidecar binary) + `bundle.resources` (`../sidecar/dist/**/*`). |
| `src-tauri/capabilities/default.json` | Added `shell:allow-execute`. |
| `src/state/qr.ts` | Legend-State `qr$` observable + actions. |
| `src/tauri/commands.ts` | invoke wrappers for the seven commands. |
| `src/tauri/events.ts` | `qr-share-event` typed listener. |
| `src/components/qr/QrSharingView.tsx` | Root view hosting the three panels. |
| `src/components/qr/SendPanel.tsx` | Host + offer UI. |
| `src/components/qr/ReceivePanel.tsx` | Join + download UI. |
| `src/components/qr/QRCodePanel.tsx` | QR code rendering (`qrcode`). |
| `src/components/qr/QRScannerDialog.tsx` | Camera scan dialog (`qr-scanner`). |
| `src/App.tsx` | Wires `QrSharingView` as a fourth mutually-exclusive view. |
| `package.json` | New deps: `qr-scanner` (camera). `qrcode` + `@types/qrcode` were already present (used by `src/components/share/GalleryQr.tsx`). |
| `src-tauri/Cargo.toml` | New dep: `tauri-plugin-shell`. |

### Dependencies

| Dependency | Status |
| --- | --- |
| `qrcode` + `@types/qrcode` | Already present (used by `GalleryQr.tsx`). |
| `qr-scanner` | Newly approved (camera scanning). |
| `tauri-plugin-shell` | Newly approved (Rust). |
| Capability `shell:allow-execute` | Added. |

---

## 6. Step-by-step integration instructions

### 6.1 Upstream reference (no clone needed)

The vendored sources are already committed under `sidecar/src/vendor/`, so
building SnapFind needs **no** upstream checkout. If you want to *diff* or
*refresh* the vendored copy, fetch the pinned commit into a scratch directory
outside the repo:

```bash
git clone --filter=blob:none https://github.com/denislupookov/altersend.git /tmp/altersend
git -C /tmp/altersend checkout 8ce6743a609c3230df577c8a004e830a2634313e
```

Provenance, the file-by-file change log, and the verification procedure are in
[`SnapFind/sidecar/src/vendor/README.md`](../SnapFind/sidecar/src/vendor/README.md) and
[`SnapFind/sidecar/src/vendor/VENDOR.md`](../SnapFind/sidecar/src/vendor/VENDOR.md).

The repo ships **no** `dist/`, no `node_modules`, and no prebuilt binary. `packages/core`
builds with tsup (`packages: 'external'`), so the `bare-*` modules are resolved at
runtime rather than bundled.

### 6.2 Build the sidecar

Portable pieces (used as-is): `TransferOrchestrator` (pure TS,
`packages/core/src/worklet/transfer/orchestrator.ts`), `packages/drive` (its `#fs`/`#path`
imports resolve to `node:fs/promises`/`node:path` under the default condition), and
hyperswarm / hyperdht / protomux / compact-encoding / b4a. The Bare-only pieces need the
port layer in `sidecar/src/port/`:

- `bare-fs` → `node:fs/promises` (shim) — imported by the worklet entry, `transfer/sender.ts`,
  `transfer/fs-utils.ts`, `identity/device-identity-store.ts`, `transfer/peer-identity-store.ts`.
- `bare-process`, `bare-os`, `Bare.IPC`, `Bare.argv`, `Bare.exit` → Node equivalents.
- `bare-rpc` → replaced by the NDJSON bridge or a local RPC shim.
- `bare-buffer/crypto/dns/tcp/tls/zlib` → Node built-ins (side-effect imports).

Record **every changed import line** in `sidecar/VENDOR.md`. Build with tsup (or
esbuild) keeping `bare-*`/node built-ins external, producing `sidecar/dist/`.

Install and build:

```powershell
cd sidecar
npm ci
npm run build          # emits dist/
```

### 6.3 Build the Rust side

1. Add `tauri-plugin-shell` to `src-tauri/Cargo.toml` and initialize the plugin in `lib.rs`.
2. Implement `src-tauri/src/qr/`: the `Sidecar` struct (lazy spawn), the stdout reader
   task (dispatch replies to oneshot senders; forward `event` messages via
   `app.emit("qr-share-event", …)`), a 30 s per-request timeout, `Mutex` shared state,
   and `tracing` logging. Commands are `async`; blocking work stays off the main thread.
3. Implement the seven commands in `src-tauri/src/commands/qr.rs`:
   `qr_share_host`, `qr_share_join`, `qr_share_offer`, `qr_share_download`,
   `qr_share_disconnect`, `qr_share_pause`, `qr_share_status`. Register them in `lib.rs`.
4. Validation: join topic must be exactly 64 ASCII hex chars → `AppError::InvalidInput`;
   empty offer/download lists rejected; offered paths filtered through
   `crate::utils::SUPPORTED_EXTENSIONS` with rejects reported, never aborting the batch.
   Sidecar failures map to `AppError::Internal`. **No new public error variant** is added.
5. Capability: add `shell:allow-execute` to `src-tauri/capabilities/default.json`.
6. Tauri config: add `bundle.externalBin` (e.g. `["binaries/snapfind-qr-sidecar"]`)
   and `bundle.resources` (e.g. `["../sidecar/dist/**/*"]`).

**`externalBin` ordering constraint:** Tauri resolves and bundles `externalBin` entries at
bundle time, so the sidecar binary must exist **before** `tauri build` runs. The sidecar
`dist/` build is therefore a prerequisite of every desktop bundle — CI must order the
build steps accordingly (sidecar build → `tauri build`).

### 6.4 Run

```powershell
npm run tauri dev
```

### 6.5 Verify with `--self-test`

```powershell
node sidecar/dist/index.js --self-test
```

The self-test runs a local loopback: host → join → share → download → byte-compare.

### 6.6 Two-instance test

1. Launch two SnapFind instances (or one instance and a second sidecar process).
2. Instance A: host a session; scan/enter the QR code on instance B.
3. Offer images from A; download on B.
4. Confirm the receiver's files land on disk and match byte-for-byte.

---

## 7. IPC contract

### 7.1 NDJSON — host → sidecar

One JSON object per line on stdin. Each request carries a unique `id`; the sidecar emits
**exactly one reply per request id**.

| Method | Args | Purpose |
| --- | --- | --- |
| `host` | `{}` | Create a session, generate join code (64 hex), join DHT. |
| `join` | `{ topic }` | Join an existing session from a join code. |
| `shareFiles` | paths | Offer files to the connected peer (extension-filtered). |
| `downloadFiles` | selection | Download accepted files to the chosen location. |
| `pauseDownload` | `{}` | Pause the active download. |
| `disconnect` | `{}` | Tear down the session. |
| `status` | `{}` | Return current session/transfer state. |

Example:

```json
{"id":"1","method":"host","args":{}}
```

### 7.2 NDJSON — sidecar → host

| Kind | Shape | Notes |
| --- | --- | --- |
| `reply` (ok) | `{"kind":"reply","id":"1","ok":true,"data":{…}}` | Data depends on the method. |
| `reply` (error) | `{"kind":"reply","id":"…","ok":false,"error":{"code":"BAD_REQUEST|UNKNOWN_COMMAND|INTERNAL_ERROR","message":"…"}}` | Code is one of the three listed. |
| `event` | `{"kind":"event","event":{…}}` | Progress/state notifications; forwarded to the webview as `qr-share-event`. |
| `log` | `{"kind":"log","level":"info","message":"…"}` | Diagnostic logging. |

Malformed stdout lines are **skipped, never fatal** to the bridge.

### 7.3 Tauri commands

| Command | Notes |
| --- | --- |
| `qr_share_host` | Starts a session; returns the join code. |
| `qr_share_join` | Validates topic (exactly 64 ASCII hex → else `AppError::InvalidInput`). |
| `qr_share_offer` | Empty list rejected; unsupported extensions reported, never aborting. |
| `qr_share_download` | Empty selection rejected. |
| `qr_share_disconnect` | Tears down the session. |
| `qr_share_pause` | Pauses the active download. |
| `qr_share_status` | Returns current state. |

All commands are `async`; requests time out after 30 s; sidecar failures map to
`AppError::Internal`.

---

## 8. Verification

| Command | What it proves | Notes |
| --- | --- | --- |
| `node sidecar/dist/index.js --self-test` | Loopback host→join→share→download→byte-compare. | Run from `sidecar/`. |
| `npm run typecheck` | TS types across the frontend. | From `SnapFind/` (app dir). |
| `npm run test` | Vitest + React Testing Library. | From `SnapFind/`. |
| `cd src-tauri && cargo check` | Rust compiles. | |
| `cd src-tauri && cargo test` | Rust unit tests. | |
| `cd src-tauri && cargo fmt --check` | Rust formatting. | |
| `npm run lint` and `npm run format:check` | ESLint + Prettier. | |
| `node node_modules/prettier/bin/prettier.cjs --check docs/qr-sharing-integration.md` | Markdown formatting of this document. | From the repo root. |
| Two-instance test | End-to-end share across two live instances. | See §6.6. |

**Known environment limitation:** in the current development environment, `npm` scripts
require `cmd.exe`, which is not always available (spawning `cmd.exe` fails with ENOENT).
When that happens, invoke the underlying binaries directly, e.g.
`node node_modules/prettier/bin/prettier.cjs --check …` instead of `npx prettier --check`.

---

## 9. Risks and open questions

1. **Native addon risk (dominant, unresolved).** The transitive Holepunch stack pulls
   `sodium-native`, `udx-native` (UDP) and `rocksdb-native`, all flagged in the lockfile
   as Bare-targeted (`engines.bare`). Under stock Node 20 these may require per-platform
   rebuilds or substitution (`udx-native` → `node:dgram`, `rocksdb-native` → a Level-style
   store, `sodium-native` → `sodium-javascript`/WebCrypto). This is a **days-to-weeks
   effort plus per-OS native toolchain setup, not an alias patch**. This is the main
   cost and the main unresolved risk of the whole integration.
2. **Sidecar-not-killed-on-exit lifecycle gap.** The sidecar is spawned lazily, but it
   is not yet guaranteed to be terminated when the app exits; a stale child process could
   outlive the host. Needs explicit teardown (e.g. kill on `ExitRequested`/drop).
3. **`externalBin` build-ordering constraint.** `tauri build` resolves `externalBin`
   entries at bundle time (see §6.3); CI must build the sidecar first or the bundle
   fails. This constraint is known but not yet exercised by a full release build.
4. **Unverified runtime protocol field names.** The drive wire message shapes
   (`start`/`need`/`chunk`/`complete`/`ack`/`cancel`, fields like `transferId`,
   `savedTo`) and the NDJSON message shapes are taken from the upstream source and this
   design; they have not yet been verified against live traffic. The `--self-test`
   loopback is the check that will validate them.

---

## 10. Out of scope

Out of scope for v1:

- Relay fallback (symmetric-NAT relay from signed DHT mutable record).
- Pairing / remembered devices.
- Browser receiver.
- Mobile.

---

## Provenance / Licensing

- Upstream: AlterSend v2.1.0, commit `8ce6743a609c3230df577c8a004e830a2634313e`,
  Apache-2.0, `https://github.com/denislupookov/altersend.git`.
- The sidecar is vendored from AlterSend under Apache-2.0; `sidecar/VENDOR.md` records
  every changed import line.
- The deep-link scheme used by SnapFind is `snapfind://join/<64-hex>` — **not**
  `altersend://`.
