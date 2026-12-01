// bare-shims.ts — re-exports Node builtins under the names the vendored
// altersend code expects, so vendored files need no edits beyond their import
// specifiers.
//
// Shaping note: the upstream `bare-fs` default export is a full fs-style
// module that exposes BOTH the callback API (`fs.stat(path, cb)`, used by
// `worklet/transfer/fs-utils.ts`) and a `promises` sub-object
// (`fs.promises.stat(...)`, used by `sender.ts`, `peer-identity-store.ts` and
// `device-identity-store.ts`). The task sketch (`export { promises as default }`)
// only provides the promises half, which would break the callback-style call
// site, so we re-export the entire `node:fs` module namespace as the default
// instead: `default` is the whole module, including `.promises`.
export * as default from 'node:fs';

// `bare-os` / `bare-process` are unused by the vendored file set (they only
// appear in `worklet/index.ts`, which is not vendored) but are provided for
// parity with the Bare surface.
export * as os from 'node:os';
export { default as process } from 'node:process';
