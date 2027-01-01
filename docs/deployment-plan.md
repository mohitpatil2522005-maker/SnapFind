---
title: Deployment & Distribution Plan
description: Desktop and mobile build pipelines, code signing, update server, rollback, launch checklist, and post-launch operations.
status: planned
last_updated: 2026-11-27
tags: [deployment, ci, code-signing, updates, distribution]
---

> **Re-audited implementation status (2026-12-30)** — `.github/workflows/ci.yml` runs frontend checks and Linux Rust format/check/test gates; `.github/workflows/release.yml` builds tagged Windows NSIS + Android APK artifacts (signing-secret gated) and `.github/workflows/security.yml` runs security checks. No code signing/notarization certificates or store releases are configured. `tauri-plugin-updater` is registered and `plugins.updater` exists with an endpoint, but `pubkey` is empty so signed in-place updates do not work yet; the frontend "Check for updates" is a config-gated manifest check (`src/lib/updater.ts`). The desktop source includes import/index/OCR/search, settings, tray/capture, Jina remote ranking and Supabase gallery sharing; database migrations are 001–012 (`CURRENT_VERSION = 12`). Azure cloud OCR (behind-config), Razorpay billing (behind-config), device sync (readiness command only) and mobile product flows remain blocked on provider configuration or out of scope. This is a target release specification, not evidence of shipped distribution.

## Table of contents

- [Overview](#overview)
- [Desktop Build Pipeline](#desktop-build-pipeline)
- [Tauri Updater Config (`tauri.conf.json`)](#tauri-updater-config-tauriconfjson)
- [Release Channels](#release-channels)
- [Mobile Build Pipeline](#mobile-build-pipeline)
- [Versioning Strategy](#versioning-strategy)
- [Code Signing & Security](#code-signing--security)
- [Update Server (Self-Hosted Option)](#update-server-self-hosted-option)
- [Package Managers (Post-Launch)](#package-managers-post-launch)
- [Rollback Procedure](#rollback-procedure)
- [Monitoring & Alerts](#monitoring--alerts)
- [Launch Checklist (Per Platform)](#launch-checklist-per-platform)
- [Post-Launch Operations](#post-launch-operations)
- [Implementation Status](#implementation-status)
- [Related Documents](#related-documents)

---

# Deployment & Distribution Plan

## Overview

| Platform | Distribution                       | Format                             | Update Mechanism                          | Review Process           |
| -------- | ---------------------------------- | ---------------------------------- | ----------------------------------------- | ------------------------ |
| Windows  | GitHub Releases + Winget + Scoop   | MSIX (Store-ready) + Portable .exe | Tauri Updater (GitHub Releases)           | Manual (no store)        |
| macOS    | GitHub Releases + Homebrew         | DMG (notarized) + .app.zip         | Tauri Updater (GitHub Releases) + Sparkle | Manual (no store)        |
| Linux    | GitHub Releases + Flathub + AUR    | AppImage + .deb + .rpm             | Tauri Updater + Flatpak                   | Manual                   |
| iOS      | TestFlight → App Store             | .ipa                               | App Store                                 | Apple Review (7-14 days) |
| Android  | Play Console Internal → Play Store | .aab                               | Play Store                                | Google Review (1-3 days) |

**Strategy**: Direct distribution for desktop (fast iteration, no 30% fee, full control), store distribution for mobile (required for reach).

> **Status:** None of the above distribution channels are active. GitHub Releases, Winget, Scoop, Homebrew, TestFlight, App Store, Play Console, Flathub, and AUR are all planned.

---

## Desktop Build Pipeline

### GitHub Actions Workflow

```yaml
# .github/workflows/build-desktop.yml
name: Build Desktop
on:
  push:
    tags: ['v*']
  workflow_dispatch:

jobs:
  build-windows:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - uses: actions/setup-node@v4
        with: { node-version: '20', cache: 'npm' }
      - run: npm ci
      - run: npm run tauri build -- --target x86_64-pc-windows-msvc
      - name: Sign MSIX
        if: env.AZURE_SIGN_CLIENT_ID != ''
        run: |
          # Azure Trusted Signing or local cert
          SignTool sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 src-tauri/target/release/bundle/msix/*.msix
      - name: Upload artifacts
        uses: actions/upload-artifact@v4
        with:
          name: windows-${{ github.ref_name }}
          path: src-tauri/target/release/bundle/

  build-macos:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - uses: actions/setup-node@v4
        with: { node-version: '20', cache: 'npm' }
      - run: npm ci
      - run: npm run tauri build -- --target x86_64-apple-darwin
      - run: npm run tauri build -- --target aarch64-apple-darwin
      - name: Create Universal DMG
        run: |
          lipo -create \
            src-tauri/target/x86_64-apple-darwin/release/bundle/dmg/*.dmg \
            src-tauri/target/aarch64-apple-darwin/release/bundle/dmg/*.dmg \
            -output src-tauri/target/universal/PhotoTextSearch.dmg
      - name: Notarize
        if: env.APPLE_ID != ''
        run: |
          xcrun notarytool submit PhotoTextSearch.dmg \
            --apple-id ${{ secrets.APPLE_ID }} \
            --team-id ${{ secrets.APPLE_TEAM_ID }} \
            --password ${{ secrets.APPLE_APP_PASSWORD }} \
            --wait
          xcrun stapler staple PhotoTextSearch.dmg
      - name: Upload artifacts
        uses: actions/upload-artifact@v4
        with:
          name: macos-${{ github.ref_name }}
          path: src-tauri/target/universal/

  build-linux:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - uses: actions/setup-node@v4
        with: { node-version: '20', cache: 'npm' }
      - run: |
          sudo apt-get update && sudo apt-get install -y \
            libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev \
            patchelf libssl-dev
      - run: npm ci
      - run: npm run tauri build
      - name: Build .deb and .rpm
        run: |
          cargo install cargo-deb cargo-rpm
          cargo deb --manifest-path src-tauri/Cargo.toml
          cargo rpm --manifest-path src-tauri/Cargo.toml
      - name: Upload artifacts
        uses: actions/upload-artifact@v4
        with:
          name: linux-${{ github.ref_name }}
          path: |
            src-tauri/target/release/bundle/appimage/
            src-tauri/target/release/debian/
            src-tauri/target/release/rpm/

  release:
    needs: [build-windows, build-macos, build-linux]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/download-artifact@v4
        with:
          pattern: *-${{ github.ref_name }}
          merge-multiple: true
      - name: Create Release
        uses: softprops/action-gh-release@v1
        with:
          files: |
            *.msix
            *.exe
            *.dmg
            *.AppImage
            *.deb
            *.rpm
          generate_release_notes: true
          draft: false
          prerelease: ${{ contains(github.ref_name, 'beta') }}
```

> **Status:** `.github/workflows/ci.yml` runs checks; `.github/workflows/release.yml` builds Windows NSIS + Android APK on version tags (requires the Android signing secret; Windows binaries are unsigned unless Authenticode signing is configured). Signing credentials and release configuration are still not set up for signed builds.

### Tauri Updater Config (`tauri.conf.json`)

```json
{
  "updater": {
    "active": true,
    "endpoints": [
      "https://releases.phototextsearch.com/{{target}}/{{current_version}}"
    ],
    "dialog": true,
    "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEQ0NkY2Qj... (minisign)"
  }
}
```

> **Status:** `tauri-plugin-updater` is registered and `plugins.updater` exists in `tauri.conf.json` (`active: true`, endpoint `https://update.snapfind.app/v1/update`, `dialog: true`), but `pubkey` is empty so signed in-place updates cannot work yet. The frontend "Check for updates" is a config-gated manifest check only. See `AGENTS.md` Planned / Not Implemented.

### Release Channels

| Channel   | Tag Pattern   | Auto-Update | Audience     |
| --------- | ------------- | ----------- | ------------ |
| `stable`  | `v*` (semver) | Yes         | All users    |
| `beta`    | `v*-beta.*`   | Opt-in      | Beta testers |
| `nightly` | `nightly-*`   | Opt-in      | Developers   |

---

## Mobile Build Pipeline

### iOS (TestFlight → App Store)

```yaml
# .github/workflows/build-ios.yml
name: Build iOS
on:
  push:
    tags: ["v*"]
  workflow_dispatch:
    inputs:
      configuration:
        type: choice
        options: [Debug, Release]
        default: Release

jobs:
  build:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - uses: actions/setup-node@v4
        with: { node-version: "20", cache: "npm" }
      - run: npm ci
      - name: Install CocoaPods
        run: cd src-tauri/gen/ios && pod install
      - name: Build IPA
        run: |
          npm run tauri ios build -- --configuration ${{ github.event.inputs.configuration }}
      - name: Upload to TestFlight
        if: github.event.inputs.configuration == 'Release'
        uses: apple-actions/upload-testflight-build@v1
        with:
          app-path: src-tauri/gen/ios/build/Release-iphoneos/PhotoTextSearch.ipa
          issuer-id: ${{ secrets.APP_STORE_CONNECT_ISSUER_ID }}
          api-key-id: ${{ secrets.APP_STORE_CONNECT_API_KEY_ID }}
          api-private-key: ${{ secrets.APP_STORE_CONNECT_API_PRIVATE_KEY }}
      - name: Upload artifact
        uses: actions/upload-artifact@v4
        with:
          name: ios-${{ github.ref_name }}
          path: src-tauri/gen/ios/build/Release-iphoneos/PhotoTextSearch.ipa
```

#### App Store Connect Checklist

- [ ] App Information: Name, subtitle, category (Productivity), privacy policy URL
- [ ] Pricing: Free (Free tier), In-App Purchases (Personal Plus, Professional)
- [ ] Privacy: Nutrition labels (Data Used to Track You: None; Data Linked to You: Identifiers, Usage Data)
- [ ] Permissions: `NSPhotoLibraryUsageDescription`, `NSCameraUsageDescription` (if camera capture added)
- [ ] Screenshots: 6.7", 6.5", 5.5", 12.9" iPad (all languages)
- [ ] App Preview Video: 30 sec (optional)
- [ ] Review Notes: "Local-first OCR, no cloud upload unless user enables sync. Test account: beta@phototextsearch.com"

> **Status:** iOS not implemented (mobile deferred); no `.ipa` builds or TestFlight uploads exist.

### Android (Play Console → Play Store)

```yaml
# .github/workflows/build-android.yml
name: Build Android
on:
  push:
    tags: ["v*"]
  workflow_dispatch:
    inputs:
      track:
        type: choice
        options: [internal, alpha, beta, production]
        default: internal

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dtolnay/rust-toolchain@stable
      - uses: actions/setup-node@v4
        with: { node-version: "20", cache: "npm" }
      - uses: actions/setup-java@v4
        with: { distribution: "temurin", java-version: "17" }
      - run: npm ci
      - name: Build AAB
        run: |
          npm run tauri android build -- --keystore-path ${{ secrets.ANDROID_KEYSTORE_PATH }} \
            --keystore-password ${{ secrets.ANDROID_KEYSTORE_PASSWORD }} \
            --key-alias ${{ secrets.ANDROID_KEY_ALIAS }} \
            --key-password ${{ secrets.ANDROID_KEY_PASSWORD }}
      - name: Upload to Play Console
        uses: r0adkll/upload-google-play@v1
        with:
          serviceAccountJsonPlainText: ${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}
          packageName: com.phototextsearch.app
          releaseFiles: src-tauri/gen/android/app/build/outputs/bundle/release/app-release.aab
          track: ${{ github.event.inputs.track }}
          status: draft
      - name: Upload artifact
        uses: actions/upload-artifact@v4
        with:
          name: android-${{ github.ref_name }}
          path: src-tauri/gen/android/app/build/outputs/bundle/release/app-release.aab
```

#### Play Console Checklist

- [ ] Store Listing: Title, short/long description, graphics (icon, feature graphic, screenshots)
- [ ] Content Rating: Questionnaire (Everyone)
- [ ] Target Audience: 13+
- [ ] Data Safety: No data collected (local-first), optional sync = encrypted, user-controlled
- [ ] App Signing: Google Play App Signing enabled
- [ ] Testing Tracks: Internal (20 testers) → Closed Beta (200) → Open Beta → Production
- [ ] Release Notes: Per version, user-facing

> **Status:** Android not implemented (mobile deferred); no `.aab` builds or Play Console uploads exist.

---

## Versioning Strategy

### Semantic Versioning

```text
MAJOR.MINOR.PATCH[-PRERELEASE]

Examples:
1.0.0           - Stable release
1.1.0           - New feature (sync, new OCR engine)
1.1.1           - Bug fix
1.2.0-beta.1    - Beta preview
1.2.0-rc.1      - Release candidate
nightly-2026-11-19 - Nightly build
```

### Version Bumping

```bash
# Automated via GitHub Action on tag push
# Manual:
npm version patch|minor|major --no-git-tag-version
cargo set-version $(node -p "require('./package.json').version")
```

### Changelog

- Generated from conventional commits (`feat:`, `fix:`, `perf:`, `docs:`, `refactor:`)
- Published to GitHub Releases + `CHANGELOG.md`
- In-app "What's New" dialog on first launch after update

> **Status:** No conventional-commit-based changelog generation or in-app "What's New" dialog exists yet.

---

## Code Signing & Security

### Windows

| Artifact      | Method                                       | Certificate                                                      |
| ------------- | -------------------------------------------- | ---------------------------------------------------------------- |
| MSIX          | Azure Trusted Signing (preferred) or EV Cert | `CN=PhotoText Search, O=PhotoText Search, L=City, S=State, C=IN` |
| Portable .exe | SignTool + timestamp                         | Same                                                             |
| Installer     | MSIX includes signature                      | N/A                                                              |

### macOS

| Artifact       | Method                                      | Certificate              |
| -------------- | ------------------------------------------- | ------------------------ |
| .app           | `codesign --deep --force --options runtime` | Developer ID Application |
| DMG            | `codesign` + `notarytool` + `stapler`       | Same                     |
| Sparkle Update | EdDSA signature (minisign)                  | Separate keypair         |

### Linux

| Artifact    | Method                              |
| ----------- | ----------------------------------- |
| AppImage    | `gpg --detach-sign` (user verifies) |
| .deb / .rpm | `dpkg-sig` / `rpmsign` (GPG)        |
| Flatpak     | Flathub signs automatically         |

### Mobile

| Platform | Method                                                |
| -------- | ----------------------------------------------------- |
| iOS      | Xcode automatic (App Store Connect)                   |
| Android  | Google Play App Signing (upload key + deployment key) |

> **Status:** No code signing certificates, notarization, or signing pipeline configured yet. Planned.

---

## Update Server (Self-Hosted Option)

If not using GitHub Releases for updates:

```bash
# Simple static file server (Caddy/NGINX)
# Structure:
releases.phototextsearch.com/
├── windows-x64/
│   ├── v1.0.0/
│   │   ├── PhotoTextSearch_1.0.0_x64.msix
│   │   ├── PhotoTextSearch_1.0.0_x64.exe
│   │   └── signature.minisig
│   └── latest -> v1.0.0 (symlink)
├── macos-universal/
│   ├── v1.0.0/
│   │   ├── PhotoTextSearch_1.0.0.dmg
│   │   └── signature.minisig
│   └── latest -> v1.0.0
└── linux-x64/
    ├── v1.0.0/
    │   ├── PhotoTextSearch_1.0.0.AppImage
    │   ├── PhotoTextSearch_1.0.0.deb
    │   ├── PhotoTextSearch_1.0.0.rpm
    │   └── signature.minisig
    └── latest -> v1.0.0
```

**Tauri Updater Endpoint**: `https://releases.phototextsearch.com/{{target}}/{{current_version}}`

> **Status:** No update server or domain (`releases.phototextsearch.com`) exists yet.

---

## Package Managers (Post-Launch)

| Manager    | Command                                           | Maintenance                       |
| ---------- | ------------------------------------------------- | --------------------------------- |
| Winget     | `winget install PhotoTextSearch`                  | Auto via GitHub Action on release |
| Scoop      | `scoop install phototextsearch`                   | PR to Scoop bucket                |
| Homebrew   | `brew install phototextsearch`                    | PR to homebrew-core or custom tap |
| Chocolatey | `choco install phototextsearch`                   | PR to Chocolatey                  |
| Flatpak    | `flatpak install flathub com.phototextsearch.App` | Flathub build bot                 |
| AUR        | `yay -S phototextsearch`                          | PKGBUILD in AUR                   |
| Snap       | `snap install phototextsearch`                    | Snapcraft.yaml + GitHub Action    |

> **Status:** None of these package manager entries exist yet; all post-launch.

---

## Rollback Procedure

### Desktop (Tauri Updater)

1. Delete faulty release from GitHub Releases
2. Previous version becomes "latest" automatically
3. Users auto-downgrade on next check (if `allowDowngrade: true`)
4. Post-mortem → fix → new patch release

### Mobile

| Platform | Rollback                                                                           |
| -------- | ---------------------------------------------------------------------------------- |
| iOS      | App Store Connect → Remove from Sale → Re-submit previous build (expedited review) |
| Android  | Play Console → Halt rollout → Promote previous version to track                    |

> **Status:** No releases exist yet; rollback procedures are untested.

---

## Monitoring & Alerts

### Release Health Dashboard (Grafana + Prometheus)

| Metric              | Source                | Alert Threshold |
| ------------------- | --------------------- | --------------- |
| Crash-free sessions | Sentry                | <99% for 1 hour |
| Update adoption     | Tauri Updater ping    | <50% in 7 days  |
| Search latency p95  | Custom events         | >500ms          |
| Index throughput    | Custom events         | <100 img/min    |
| Sync failure rate   | PowerSync logs        | >5%             |
| App Store rating    | App Store Connect API | <4.0 stars      |

### On-Call Rotation

- Primary: Lead developer
- Secondary: Backend engineer
- Escalation: CTO/Founder

> **Status:** No monitoring dashboard, no Sentry project, no on-call rotation configured yet.

---

## Launch Checklist (Per Platform)

### Windows

- [ ] MSIX installs via double-click, appears in Start Menu
- [ ] File associations: `.jpg`, `.png`, `.heic`, `.webp` → "Open with PhotoText Search"
- [ ] Uninstall clean (no orphaned files/registry)
- [ ] SmartScreen reputation established (downloads >1000)
- [ ] Winget/Scoop packages updated

### macOS

- [ ] DMG mounts, drag-to-Applications works
- [ ] Notarization stapled (Gatekeeper passes)
- [ ] Sparkle updates work (check for updates menu)
- [ ] Homebrew formula updated
- [ ] Universal binary runs on Intel + Apple Silicon

### Linux

- [ ] AppImage runs on Ubuntu 22.04+, Fedora 38+, Arch
- [ ] .deb installs on Ubuntu/Debian, .rpm on Fedora/RHEL
- [ ] Desktop entry appears in app launcher
- [ ] Flatpak builds on Flathub
- [ ] AUR package builds

### iOS

- [ ] TestFlight build installs on iPhone 13/14/15, iPad
- [ ] App Store review passed (no guideline violations)
- [ ] In-app purchases work (Sandbox → Production)
- [ ] Privacy manifest uploaded
- [ ] ATT not required (no tracking)

### Android

- [ ] AAB uploads to Play Console without errors
- [ ] Internal test track installs on 5+ devices
- [ ] Play Protect certification passes
- [ ] Data Safety form accurate
- [ ] In-app purchases work (Licensed testers)

---

## Post-Launch Operations

### Week 1

- [ ] Monitor Sentry for new crash patterns
- [ ] Respond to all support emails <4 hours
- [ ] Track adoption: downloads, activations, searches/user
- [ ] Hotfix any critical bugs (crash, data loss)

### Month 1

- [ ] First minor release (1.1.0) with top user requests
- [ ] Analyze conversion funnel: install → import → search → upgrade
- [ ] Collect NPS, iterate onboarding
- [ ] Update docs based on FAQ

### Ongoing

- [ ] Monthly minor releases (features + fixes)
- [ ] Quarterly major releases (new OCR engines, platforms)
- [ ] Security updates within 48h of dependency CVEs
- [ ] Annual review: pricing, competitors, tech debt

---

## Implementation Status

| Area                                             | Implemented | Planned / Not Started                 |
| ------------------------------------------------ | ----------- | ------------------------------------- |
| CI (GitHub Actions)                              | ✅ Yes (`ci.yml`, `release.yml`, `security.yml`) | —                                     |
| Code signing (Windows/macOS/Linux)               | —           | Not configured (signing-secret gated in `release.yml`) |
| Notarization (macOS)                             | —           | Not configured                        |
| Tauri Updater                                    | 🟡 Config exists (`tauri-plugin-updater` + `plugins.updater` endpoint) | `pubkey` empty — signed updates not working; no update server |
| Update server / domain                           | —           | Not set up (`update.snapfind.app` not deployed) |
| Package managers (Winget, Scoop, Homebrew, etc.) | —           | Not registered                        |
| iOS / Android builds & store submission          | —           | Mobile not implemented                |
| Release channels (stable/beta/nightly)           | —           | Not configured                        |
| Changelog generation                             | —           | Not implemented                       |
| Monitoring / on-call                             | —           | Not configured                        |
| Core desktop data path (import/index/OCR/search) | ✅ Yes      | —                                     |
| Local-first on-device OCR                        | ✅ Yes      | —                                     |
| DB migrations 001–012 + WAL pragmas              | ✅ Yes      | —                                     |

---

## Related Documents

| Topic                              | File                          |
| ---------------------------------- | ----------------------------- |
| Security controls & key management | `docs/security-plan.md`       |
| Sync design                        | `docs/sync.md`                |
| Legal & store disclosures          | `docs/legal-plan.md`          |
| Billing / IAP entitlements         | `docs/billing-plan.md`        |
| Week-by-week delivery              | `docs/implementation-plan.md` |
| Observability / release health     | `docs/observability-plan.md`  |
