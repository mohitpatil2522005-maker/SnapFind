// Bridge module: what the vendored drive package imports as `#path` (its
// package `imports` map resolves that to `path` under Node). Used by the
// vendored drive files after rewriting the `#path` specifier to a relative
// path.
export { default } from 'node:path';
