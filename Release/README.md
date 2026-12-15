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
| `snapfind.exe` | The release build. Frontend assets and icons are embedded, so it runs from any folder with no installation step. |
| `portable.exe` | The same build under the name you drop into a USB stick. Identical to `snapfind.exe` — Tauri v2 has no separate portable target, and the installer patches only the bundle-type metadata into the binary. |
| `setup.exe` | The NSIS installer. Run it to install SnapFind. |
| `snapfind_0.1.0_x64-setup.exe` | The same installer under its versioned name. |
| `snapfind_0.1.0_x64_en-US.msi` | The MSI installer (Windows Installer package). |
| `archive/` | Older builds kept for reference. Not the current one. |
| `debug/` | Debug builds and Cargo test binaries. For troubleshooting only. |

The current build is the newest `snapfind.exe` at the top level. Every file
here comes from the same compile — compare the SHA-256 values to confirm it.

## How the files get here

| Command (from `SnapFind/`) | Result |
| --- | --- |
| `npm run build:release` | NSIS installer + release binary copied here |
| `npm run build:portable` | `portable.exe` (no installer needed) copied here |
| `npm run build:nsis` | NSIS installer only |

All three call `scripts/copy-to-release.mjs`, which creates this folder when
it is missing, copies every `.exe` it finds from `src-tauri/target/release/`
and prints the SHA-256 of each file.

## After building

1. Run `snapfind.exe` (or the installer) straight from this folder.
2. Check the SHA-256 of the file before sharing it — the build script prints
   it.
3. User data (the library database, thumbnails and settings) is written to
   `%APPDATA%\com.mohit.snapfind`, not next to the executable.
