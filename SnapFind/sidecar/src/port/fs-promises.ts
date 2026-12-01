// Bridge module: what the vendored drive package imports as `#fs` (its
// package `imports` map resolves that to `fs/promises` under Node). Used by
// the vendored drive file after rewriting the `#fs` specifier to a relative
// path (Node package `imports` targets must start with `./`).
export { default } from 'node:fs/promises';
export * from 'node:fs/promises';
