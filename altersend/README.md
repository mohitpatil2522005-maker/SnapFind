# `altersend/` — in-repo provenance record (not a submodule)

This directory is **part of the SnapFind repository**. It is *not* a git
submodule and it is *not* a second checkout of upstream AlterSend. A plain
`git clone` of SnapFind gives you everything here; there is nothing to
initialise and nothing to fetch.

| Field | Value |
| --- | --- |
| Upstream project | [denislupookov/altersend](https://github.com/denislupookov/altersend) |
| License | Apache-2.0 (verbatim text in [`LICENSE`](LICENSE), attribution in [`NOTICE`](NOTICE)) |
| Pinned commit | `8ce6743a609c3230df577c8a004e830a2634313e` (v2.1.0, 2026-11-19) |
| SnapFind role | Provenance only — **not** part of the SnapFind build |

## Where the AlterSend code actually lives

The AlterSend sources SnapFind uses are **vendored into the app**, not linked
from here:

```
SnapFind/sidecar/src/vendor/
├── drive/     ← @altersend/drive     (transfer engine)
├── worklet/   ← @altersend/core      (TransferOrchestrator, peers, relay, rpc)
├── VENDOR.md  ← file-by-file record of every change made
├── LICENSE    ← Apache-2.0
└── NOTICE     ← upstream attribution
```

[`SnapFind/sidecar/src/vendor/VENDOR.md`](../SnapFind/sidecar/src/vendor/VENDOR.md)
lists every vendored file, its upstream source path, and the exact adaptation
applied (`.js` import extensions for NodeNext, Bare-runtime shims, and the one
rewritten backend — `peers/store.ts`).

The vendored copy is the **single source of truth** for the build. This
directory exists so the provenance (which upstream, which commit, which
license) is recorded *inside* the repository instead of pointing at an
external clone that may move or disappear.

## Verifying the vendored copy against upstream

Fetch the pinned commit into a scratch directory and diff:

```bash
git clone --filter=blob:none https://github.com/denislupookov/altersend.git /tmp/altersend
git -C /tmp/altersend checkout 8ce6743a609c3230df577c8a004e830a2634313e

# Files VENDOR.md marks as "none" (unchanged) must be byte-identical:
diff -q SnapFind/sidecar/src/vendor/drive/src/engine/types.ts \
        /tmp/altersend/packages/drive/src/engine/types.ts

diff -q SnapFind/sidecar/src/vendor/worklet/relay/dht.ts \
        /tmp/altersend/packages/core/src/worklet/relay/dht.ts
```

Files marked as *changed* differ only by the import rewrites documented in
`VENDOR.md`.

## Refreshing the vendored copy

1. Re-pin: choose the new upstream commit and record it here and in
   `VENDOR.md`.
2. Re-copy only the files listed in `VENDOR.md` (the sidecar deliberately does
   **not** carry the rest of upstream: the Bare entry points, the hyperdb
   schema, and upstream tests are excluded on purpose — see the
   "Not vendored (deliberately)" section).
3. Re-apply the documented import edits.
4. `cd SnapFind/sidecar && npm run typecheck && npm run build`, then
   `cd SnapFind && npm run build:sidecar`.
5. Re-run the verification diff above.

## History note

An earlier revision recorded `altersend` as a gitlink (`160000 commit
fbebd73…`). That commit **does not exist in the upstream repository**, so
`git submodule update --init` could never succeed and every fresh clone got an
empty directory plus a failing submodule command. The gitlink and the
`.gitmodules` file that referenced it have been removed in favour of this
in-repo record.
