# Release

Built SnapFind executables live here.

This folder is the single, fixed destination for every binary the app
produces — `SnapFind.exe`, the NSIS installer (`*-setup.exe`) and
`portable.exe`. Nothing in this folder is committed to git: the executables
are build outputs, and a few megabytes of binary in every clone is exactly
what makes a repository unpleasant to work with.

## How the files get here

| Command (from `SnapFind/`) | Result |
| --- | --- |
| `npm run build:release` | NSIS installer + release binary copied here |
| `npm run build:portable` | `portable.exe` (no installer needed) copied here |
| `npm run build:nsis` | NSIS installer only |

Both build scripts call `scripts/copy-to-release.mjs`, which creates this
folder when it is missing and copies every `.exe` it finds from
`src-tauri/target/release/bundle/`.

## After building

1. Run `SnapFind.exe` (or `*-setup.exe` to install) straight from this folder.
2. Check the SHA-256 of the file before sharing it — the build scripts print it.
