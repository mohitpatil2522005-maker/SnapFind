# Release

Built SnapFind executables live here.

This folder is the single, fixed destination for every binary the app
produces — `snapfind.exe`, the installer (`*.msi`) and the NSIS setup
(`*-setup.exe`). Nothing in this folder is committed to git: the executables
are build outputs, and a few megabytes of binary in every clone is exactly
what makes a repository unpleasant to work with.

## What is in here

| File | What it is |
| --- | --- |
| `snapfind.exe` | The release build. Frontend assets and icons are embedded, so it runs from any folder with no installation step — this is also the portable binary. |
| `snapfind_0.2.0_x64-setup.exe` | The NSIS installer. Run it to install SnapFind. |
| `SnapFind-v0.2.0-arm64.apk` | The signed Android APK (`npm run build:apk`). |
| `SHA256SUMS.txt` | SHA-256 of the Windows executables staged by `copy-to-release.mjs`. |
| `archive/` | Older builds kept for reference. Not the current one. |
| `debug/` | Debug builds and Cargo test binaries. For troubleshooting only. |

Each desktop package has exactly one file: the release/portable binary
`snapfind.exe` and the installer `snapfind_<version>_x64-setup.exe`. The old
`portable.exe` / `setup.exe` aliases were byte-identical duplicates; they are
no longer staged and `copy-to-release.mjs` removes any leftover copies.

The current build is the newest `snapfind.exe` at the top level. Every file
here comes from the same compile — compare the SHA-256 values to confirm it.

## How the files get here

| Command (from `SnapFind/`) | Result |
| --- | --- |
| `npm run build:release` | NSIS installer + release binary, then allow-listed copies staged here with `SHA256SUMS.txt` |
| `npm run build:portable` | alias of `npm run build:nsis` — the release binary `snapfind.exe` is the portable build |
| `npm run build:nsis` | NSIS installer only (in the bundle dir, not staged here) |
| `npm run build:apk` | Signed `SnapFind-v<version>-arm64.apk` copied here |
| `node scripts/build-all.mjs` | Windows + Android together, all staged here |

`scripts/copy-to-release.mjs` (called by `build:release`) creates this folder
when it is missing and copies an exact allow-list for the `package.json`
version — `snapfind.exe` and `snapfind_<version>_x64-setup.exe` — failing if
either is missing. Stale or unrelated `.exe`s in the target directory are
never staged.

## After building

1. Run `snapfind.exe` (or the installer) straight from this folder.
2. Check the SHA-256 of the file before sharing it — the build script prints
   it.
3. User data (the library database, thumbnails and settings) is written to
   `%APPDATA%\com.mohit.snapfind`, not next to the executable.
