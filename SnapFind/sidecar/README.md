# snapfind-qr-sidecar

A Node.js sidecar for SnapFind that ports the **AlterSend P2P core** so it
runs under **plain Node 20+** (not the Bare runtime), and exposes it over
newline-delimited JSON (NDJSON) on stdio.

```
Tauri (Electron-style host)          sidecar (this package)
─────────────────────────────         ──────────────────────────────
spawns node dist/index.js ─────────► reads {"id,method,args} lines on stdin
                                    runs TransferOrchestrator (vendored)
                                    writes {"kind:reply|event|log"} NDJSON
```

## Why it exists

SnapFind's desktop app (Tauri) cannot host AlterSend's Bare worklet in-process:
`packages/core/src/worklet/index.ts` is Bare-only (`Bare.IPC`, `bare-process`,
`bare-fs`, side-effect imports of `bare-buffer/crypto/dns/tcp/tls/zlib`,
`bare-rpc`). The sidecar wraps the portable parts of AlterSend
(`TransferOrchestrator` + the `@altersend/drive` engine + hyperswarm/hyperdht
stack) in a dependency-free process boundary, so the Tauri app can drive P2P
file transfer over a pipe.

## Provenance

Vendored from [altersend](https://github.com/denislupookov/altersend)
(Apache-2.0), commit `8ce6743a609c3230df577c8a004e830a2634313e`
(v2.1.0). See [`src/vendor/VENDOR.md`](src/vendor/VENDOR.md) for the exact
file list, the changes made, and why. This package does **not** modify the
vendored sources beyond those documented import adaptations.

No upstream clone and no submodule is required: the vendored sources under
`src/vendor/` are the single source of truth, and the provenance record lives
in-repo at [`src/vendor/README.md`](src/vendor/README.md), next to the sources
it describes. The verbatim Apache-2.0 license text and upstream `NOTICE` ship
in `src/vendor/` too.

## NOTICE

This product includes software developed by AlterSend
(https://github.com/denislupookov/altersend), licensed under the Apache
License 2.0. The vendored sources preserve their original license headers and
are unmodified except for the import/adaptation changes documented in
`src/vendor/VENDOR.md`.

## Build & run

```bash
npm ci            # or npm install
npm run typecheck # tsc --noEmit
npm run build     # tsc -p tsconfig.json -> dist/
node dist/index.js --storage=<dir>   # optional storage/identity dir
node dist/index.js --self-test        # local loopback verification
```

Flags (same as the Electron host passes):

| Flag               | Meaning                                                                    |
| ------------------ | -------------------------------------------------------------------------- |
| `--storage=<dir>`  | storage root; also used as identity root when `--identity` is absent       |
| `--identity=<dir>` | identity root (device identity + topic keys are stored here)               |
| `--self-test`      | run a local host+join+share+download loopback and print one self-test line |

`--self-test` performs a real hyperswarm/hyperdht loopback, so it needs
**outbound UDP/DNS** (DHT bootstrap + hole punching). On a network that blocks
that egress it fails with `timed out waiting for host peer connection` after
the host has already been created and the files shared — that is an
environment failure, not a vendored-code failure.

Defaults: `os.tmpdir()/snapfind-qr-sidecar`. All diagnostics go to stderr or
to NDJSON `log` lines; stdout carries NDJSON only.

## NDJSON protocol

Requests: one JSON object per line on stdin, `{"id":"<string>","method":"<name>","args":{...}}`.

Replies (exactly one per request id, even on error):

```jsonc
{"kind":"reply","id":"1","ok":true,"data":{...}}
{"kind":"reply","id":"1","ok":false,"error":{"code":"BAD_REQUEST","message":"..."}}
```

| method          | args                               | result (`data`)                                              |
| --------------- | ---------------------------------- | ------------------------------------------------------------ |
| `host`          | `{}`                               | `{ topic }`                                                  |
| `join`          | `{ topic: string }`                | `{ state: "joined" }`                                        |
| `shareFiles`    | `{ requests: ShareFileRequest[] }` | `{ acceptedFiles: number }`                                  |
| `downloadFiles` | `{ files: DownloadFileRequest[] }` | `{ files: DownloadFileResult[] }`                            |
| `pauseDownload` | `{ fileId: string }`               | (void)                                                       |
| `disconnect`    | `{}`                               | `{ state: "disconnected" }`                                  |
| `status`        | `{}`                               | session snapshot `{ role, topic, peers, state, transferId }` |

Error codes: `BAD_REQUEST` (invalid args), `UNKNOWN_COMMAND` (unknown method),
`INTERNAL_ERROR` (thrown exception, message attached). Malformed request lines
produce a `BAD_REQUEST` reply with `id: null`.

Events are forwarded as they happen:

```jsonc
{"kind":"event","event":{"type":"status","state":"peer-connected","peer":"…","peers":1}}
{"kind":"log","level":"info","message":"…"}
```

`status` is synthesized from a small local mirror updated from `role`/
`status`/`transfer-start` events (the orchestrator exposes no public getter).

## Limitations

This is a port, not a full AlterSend re-implementation:

- **Only** `host` / `join` / `shareFiles` / `downloadFiles` / `pauseDownload` /
  `disconnect` (+ `status`) are wired in the NDJSON dispatch table.
- Relay fallback (`setRelayConfig`, custom relays, web-relay upgrade) is
  **not** wired in v1; relay configuration stays disabled, so direct
  peer-to-peer connections are used.
- Pairing / remembered-devices (`rememberVote`, `peersList`, `inviteDevice`,
  `renamePeer`, …) are out of scope for v1. The `RememberedPeerStore`
  persistence backend is replaced by an atomic JSON-file store (the upstream
  hyperdb/RocksDB backend is Bare-targeted); the coordinator logic still runs
  with an empty remembered-peer set.
- The device identity never resolves unless `initDeviceSecret` is called;
  without it, discovery/recognition/remember coordinators idle harmlessly.
- No encryption of the local identity/storage files (plain JSON, same as
  upstream's plain-file stores).
- `node` >= 20 is required; the package is ESM (`"type": "module"`).
