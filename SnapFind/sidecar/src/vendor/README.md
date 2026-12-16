# AlterSend — in-repo provenance record (not a submodule)

This file and the sources around it are **part of the SnapFind repository**.
AlterSend is _not_ a git submodule and _not_ a second checkout of upstream. A
plain `git clone` of SnapFind gives you everything here; there is nothing to
initialise and nothing to fetch. The provenance record lives **with the
vendored code it describes**, in `SnapFind/sidecar/src/vendor/`.

| Field            | Value                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------- |
| Upstream project | [denislupookov/altersend](https://github.com/denislupookov/altersend)                 |
| License          | Apache-2.0 (verbatim text in [`LICENSE`](LICENSE), attribution in [`NOTICE`](NOTICE)) |
| Pinned commit    | `8ce6743a609c3230df577c8a004e830a2634313e` (v2.1.0, 2026-11-19)                       |
| SnapFind role    | Provenance for the vendored sources in this directory — the build uses them directly  |

## What lives here

```
SnapFind/sidecar/src/vendor/
├── README.md  ← this provenance record
├── drive/     ← @altersend/drive     (transfer engine)
├── worklet/   ← @altersend/core      (TransferOrchestrator, peers, relay, rpc)
├── VENDOR.md  ← file-by-file record of every change made
├── LICENSE    ← Apache-2.0
└── NOTICE     ← upstream attribution
```

[`VENDOR.md`](VENDOR.md) lists every vendored file, its upstream source path,
and the exact adaptation applied (`.js` import extensions for NodeNext,
Bare-runtime shims, and the one rewritten backend — `peers/store.ts`).

The vendored copy is the **single source of truth** for the build; this
directory exists so the provenance (which upstream, which commit, which
license) is recorded _inside_ the repository instead of pointing at an
external clone that may move or disappear.

## Verifying the vendored copy against upstream

Fetch the pinned commit into a scratch directory and diff (paths below are
relative to the repository root):

```bash
git clone --filter=blob:none https://github.com/denislupookov/altersend.git /tmp/altersend
git -C /tmp/altersend checkout 8ce6743a609c3230df577c8a004e830a2634313e

# Files VENDOR.md marks as "none" (unchanged) must be byte-identical:
diff -q SnapFind/sidecar/src/vendor/drive/src/engine/types.ts \
        /tmp/altersend/packages/drive/src/engine/types.ts

diff -q SnapFind/sidecar/src/vendor/worklet/relay/dht.ts \
        /tmp/altersend/packages/core/src/worklet/relay/dht.ts
```

Files marked as _changed_ differ only by the import rewrites documented in
`VENDOR.md`.

## Refreshing the vendored copy

1. Re-pin: choose the new upstream commit and record it here and in
   `VENDOR.md`.
2. Re-copy only the files listed in `VENDOR.md` (the sidecar deliberately does
   **not** carry the rest of upstream: the Bare entry points, the hyperdb
   schema, and upstream tests are excluded on purpose — see the
   "Not vendored (deliberately)" section in `VENDOR.md`).
3. Re-apply the documented import edits.
4. `cd SnapFind/sidecar && npm ci && npm run typecheck && npm run build`, then
   `node dist/index.js --self-test` and `cd .. && npm run build:sidecar`.
5. Re-run the verification diff above.

## History note

An earlier revision recorded `altersend` as a gitlink (`160000 commit
fbebd73…`). That commit **does not exist in the upstream repository**, so
`git submodule update --init` could never succeed and every fresh clone got an
empty directory plus a failing submodule command. The gitlink and the
`.gitmodules` file that referenced it were removed in favour of this in-repo
record, which originally lived in a top-level `altersend/` directory and was
later moved next to the sources it describes.
