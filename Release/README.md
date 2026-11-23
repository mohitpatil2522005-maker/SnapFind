# SnapFind Release Directory

This directory contains built executables for SnapFind.

## Contents
- `snapfind.exe` - Main application executable (portable)
- `setup.exe` - Installer for Windows

## Build Instructions
```bash
cd SnapFind
npm run build:portable
npm run build:nsis
```

Built executables are automatically copied here after build completes.