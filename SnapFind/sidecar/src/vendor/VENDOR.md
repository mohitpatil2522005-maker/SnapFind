# VENDOR.md

Everything under `src/vendor/` is copied from the
[altersend](https://github.com/denislupookov/altersend) repository (Apache-2.0),
commit **`8ce6743a609c3230df577c8a004e830a2634313e`** (v2.1.0), and then
minimally adapted to run under plain Node 20+ with this package's NodeNext
TypeScript build.

This vendored copy is the **single source of truth** for the SnapFind build.
The upstream repository is *not* checked out into this repo and is *not* a
submodule — provenance is recorded in-repo at
[`altersend/README.md`](../../../../altersend/README.md), which also documents
how to diff the vendored files against the pinned upstream commit.

## License and attribution

The vendored code is Apache-2.0. The verbatim license text and upstream
attribution travel with it:

| File | Contents |
| --- | --- |
| [`LICENSE`](LICENSE) | Apache License 2.0, verbatim from upstream (unmodified) |
| [`NOTICE`](NOTICE) | Upstream `NOTICE`, verbatim ("AlterSend / Copyright 2024 AlterSend") |
| [`../../../../altersend/LICENSE`](../../../../altersend/LICENSE) | Second copy, kept at the repository-level provenance directory |

The original license headers on individual vendored files are preserved
untouched. Adaptations are limited to the import/`shim` rewrites and the single
rewritten backend documented below; no upstream *behavior* is changed.

The vendored code is **not** modified in behavior. The exact difference per
file is listed below. Two categories of mechanical changes apply throughout:

1. **Relative import specifiers gained `.js`**. The upstream worklet builds
   with bundler resolution (extensionless relative imports); this sidecar
   builds with `tsc` + NodeNext, which requires real file extensions. Every
   relative `import … from './x'` / `'../y'` was rewritten to
   `'./x.js'` / `'../y.js'` (TypeScript resolves the `.js` to the `.ts`
   source; Node runs the emitted `.js`). This is semantics-neutral.
2. **Bare-runtime imports were replaced** with the shim in
   `src/port/bare-shims.ts` or with Node builtins (see each file below).

## Shims (new, not vendored)

| File | Purpose |
| --- | --- |
| `src/port/bare-shims.ts` | default export = whole `node:fs` module (callback API **and** `.promises`), plus `os`/`process` re-exports |
| `src/port/fs-promises.ts` | `export { default } from 'node:fs/promises'` (what drive imports as `#fs`) |
| `src/port/path.ts` | `export { default } from 'node:path'` (what drive imports as `#path`) |
| `src/vendor/types.d.ts` | ambient types for `hypercore-crypto`, `hyperswarm`, `hyperdht`, `protomux`, `compact-encoding` + `setTimeout`/`clearTimeout` overloads, adapted from `packages/core/src/types.d.ts` (Bare-only declarations dropped) |

`bare-fs` shape note: upstream code uses `import fs from 'bare-fs'` and calls
both `fs.stat(path, cb)` (`transfer/fs-utils.ts`) and `fs.promises.*`
(`sender.ts`, `peer-identity-store.ts`, `device-identity-store.ts`). The
default export therefore must be the whole fs module, not just the promises
half.

## Vendored files and changes

Source root: `packages/<pkg>/src/…` in the altersend clone. Destination root:
`src/vendor/…` here.

### `@altersend/drive` → `drive/`

The upstream `@altersend/drive` package is **not published to npm** (private in
the repo), so its source is vendored instead of being installed. Under Node
its package `imports` map resolves `#fs` → `fs/promises` and `#path` → `path`;
here we rewrite those specifiers to the bridge modules above.

| Vendored file | Source | Changes |
| --- | --- | --- |
| `drive/src/index.ts` | `packages/drive/src/native.ts` (composition) | **Replaced** the engine-only `index.ts` with the composition of `native.ts` (the upstream Node entry): engine exports + `firstFreePath` + `disk-reader`/`disk-writer` + `api/drive`. Needed because core imports `sendFile`, `receiveFile`, `discardPartial`, `firstFreePath` from `@altersend/drive`, which upstream provides via `native.ts`. Internal relative imports got `.js`. |
| `drive/src/transport.ts` | `packages/drive/src/transport.ts` | `'./engine/types'` → `'./engine/types.js'` |
| `drive/src/engine/types.ts` | `packages/drive/src/engine/types.ts` | none (byte-identical) |
| `drive/src/engine/timeout.ts` | `packages/drive/src/engine/timeout.ts` | none |
| `drive/src/engine/sender.ts` | `packages/drive/src/engine/sender.ts` | relative imports got `.js` |
| `drive/src/engine/receiver.ts` | `packages/drive/src/engine/receiver.ts` | relative imports got `.js` |
| `drive/src/engine/paths.ts` | `packages/drive/src/engine/paths.ts` | `'#path'` → `'../../../../port/path.js'` |
| `drive/src/engine/errors.ts` | `packages/drive/src/engine/errors.ts` | none |
| `drive/src/engine/constants.ts` | `packages/drive/src/engine/constants.ts` | none |
| `drive/src/engine/chunker.ts` | `packages/drive/src/engine/chunker.ts` | none |
| `drive/src/engine/bitmap.ts` | `packages/drive/src/engine/bitmap.ts` | none |
| `drive/src/adapters/disk-reader.ts` | `packages/drive/src/adapters/disk-reader.ts` | `'#fs'` → `'../../../../port/fs-promises.js'` |
| `drive/src/adapters/disk-writer.ts` | `packages/drive/src/adapters/disk-writer.ts` | `'#fs'` → `'../../../../port/fs-promises.js'`; `'#path'` → `'../../../../port/path.js'` |
| `drive/src/adapters/read-range.ts` | `packages/drive/src/adapters/read-range.ts` | none |
| `drive/src/api/drive.ts` | `packages/drive/src/api/drive.ts` | `'#path'` → `'../../../../port/path.js'`; relative imports got `.js` |
| `drive/src/runtime.d.ts` | `packages/drive/src/runtime.d.ts` | none (kept for provenance; no longer load-bearing) |

### `@altersend/core` worklet → `worklet/`

| Vendored file | Source (`packages/core/src/`) | Import changes |
| --- | --- | --- |
| `worklet/transfer/orchestrator.ts` | `worklet/transfer/orchestrator.ts` | `'@altersend/drive'` → `'../../drive/src/index.js'`; relative imports got `.js` |
| `worklet/transfer/sender.ts` | `worklet/transfer/sender.ts` | `'bare-fs'` → `'../../../port/bare-shims.js'`; relative imports got `.js` |
| `worklet/transfer/receiver.ts` | `worklet/transfer/receiver.ts` | `'@altersend/drive'` → `'../../drive/src/index.js'`; relative imports got `.js` |
| `worklet/transfer/swarm.ts` | `worklet/transfer/swarm.ts` | relative imports got `.js` |
| `worklet/transfer/control-channel.ts` | `worklet/transfer/control-channel.ts` | relative imports got `.js` |
| `worklet/transfer/topic-auth.ts` | `worklet/transfer/topic-auth.ts` | none |
| `worklet/transfer/protocol.ts` | `worklet/transfer/protocol.ts` | none |
| `worklet/transfer/fs-utils.ts` | `worklet/transfer/fs-utils.ts` | `'bare-fs'` → `'../../../port/bare-shims.js'` |
| `worklet/transfer/drive.ts` | `worklet/transfer/drive.ts` | `'@altersend/drive/transport'` → `'../../drive/src/transport.js'`; `'@altersend/drive'` → `'../../drive/src/index.js'`; relative imports got `.js` |
| `worklet/transfer/download-events.ts` | `worklet/transfer/download-events.ts` | relative imports got `.js` |
| `worklet/transfer/utils.ts` | `worklet/transfer/utils.ts` | none (only `hyperswarm` type import) |
| `worklet/transfer/peer-lost-error.ts` | `worklet/transfer/peer-lost-error.ts` | none |
| `worklet/transfer/rate-limiter.ts` | `worklet/transfer/rate-limiter.ts` | none |
| `worklet/transfer/connect-progress.ts` | `worklet/transfer/connect-progress.ts` | relative imports got `.js` |
| `worklet/transfer/control-validation.ts` | `worklet/transfer/control-validation.ts` | relative imports got `.js` |
| `worklet/transfer/peer-identity-store.ts` | `worklet/transfer/peer-identity-store.ts` | `'bare-fs'` → `'../../../port/bare-shims.js'`; relative imports got `.js`; `ensureDir` mkdir chain gained `.then(() => undefined)` to satisfy `Promise<void>` under `@types/node` |
| `worklet/identity/device-identity-store.ts` | `worklet/identity/device-identity-store.ts` | `'bare-fs'` → `'../../../port/bare-shims.js'`; `'./device-type'` → `'./device-type.js'`; `ensureDir` mkdir chain gained `.then(() => undefined)` |
| `worklet/identity/device-type.ts` | `worklet/identity/device-type.ts` | none |
| `worklet/rpc/events.ts` | `worklet/rpc/events.ts` | relative imports got `.js` |
| `worklet/rpc/protocol.ts` | `worklet/rpc/protocol.ts` | relative imports got `.js` |
| `worklet/rpc/commands.ts` | `worklet/rpc/commands.ts` | none |
| `worklet/peers/store.ts` | `worklet/peers/store.ts` | **Rewritten backend**: upstream uses hyperdb/RocksDB (`hyperdb.rocks`) with a schema from `schema/spec/hyperdb/index.js` — Bare-targeted, native bindings, and outside the pinned dependency set. Replaced with an atomic JSON-file store (`<root>/remembered.json`) exposing the identical public API (`list/get/remember/forget/clear/setBlocked/rename/setMine/setAutoAccept/touch/close`) with the same semantics (serialized op queue, degraded-mode fallback, key normalization, merge-on-remember). |
| `worklet/peers/remembered-peer.ts` | `worklet/peers/remembered-peer.ts` | relative imports got `.js` |
| `worklet/peers/remember-coordinator.ts` | `worklet/peers/remember-coordinator.ts` | relative imports got `.js` |
| `worklet/peers/recognition-coordinator.ts` | `worklet/peers/recognition-coordinator.ts` | relative imports got `.js` |
| `worklet/peers/discovery.ts` | `worklet/peers/discovery.ts` | relative imports got `.js` |
| `worklet/peers/pairing-coordinator.ts` | `worklet/peers/pairing-coordinator.ts` | relative imports got `.js` |
| `worklet/peers/pairing.ts` | `worklet/peers/pairing.ts` | relative imports got `.js` |
| `worklet/peers/vote.ts` | `worklet/peers/vote.ts` | relative imports got `.js` |
| `worklet/peers/normalize-key.ts` | `worklet/peers/normalize-key.ts` | none |
| `worklet/peers/rendezvous.ts` | `worklet/peers/rendezvous.ts` | none |
| `worklet/relay/config.ts` | `worklet/relay/config.ts` | none |
| `worklet/relay/conf.ts` | `worklet/relay/conf.ts` | relative imports got `.js` |
| `worklet/relay/announce.ts` | `worklet/relay/announce.ts` | relative imports got `.js` |
| `worklet/relay/dht.ts` | `worklet/relay/dht.ts` | none |
| `worklet/relay/status.ts` | `worklet/relay/status.ts` | relative imports got `.js` |
| `worklet/relay/testConnection.ts` | `worklet/relay/testConnection.ts` | relative imports got `.js` |
| `worklet/relay/networkCheck.ts` | `worklet/relay/networkCheck.ts` | relative imports got `.js` |
| `worklet/relay/upgradeWebRelay.ts` | `worklet/relay/upgradeWebRelay.ts` | relative imports got `.js` |

### Not vendored (deliberately)

- `worklet/index.ts` — Bare entry point (`Bare.IPC`, `Bare.argv`, `bare-process`,
  `bare-os`, `bare-fs`, side-effect `bare-buffer/crypto/dns/tcp/tls/zlib`
  imports). Replaced by `src/index.ts`.
- `worklet/rpc/server.ts` — `bare-rpc` transport. Replaced by the NDJSON
  dispatch in `src/index.ts`.
- `worklet/process-handlers.ts`, `worklet/abort/` — not in the orchestrator's
  import graph.
- `packages/core/schema/` — hyperdb schema compiler output (only needed by the
  replaced `store.ts` backend).
- All `*.test.ts` files.
