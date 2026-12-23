# SnapFind Mobile

Local-first mobile companion to the desktop **SnapFind** (PhotoText Search)
app. Import photos from the gallery or camera, recognise the text inside
them **on-device** (Google ML Kit), and search that text later — no account
and no upload needed.

> This is a **separate Flutter project** from the desktop Tauri app in
> `../SnapFind/`. The two share the product design and the local data model,
> but Flutter cannot call Tauri IPC, so the mobile core flow is implemented
> natively in Dart (sqflite + ML Kit). Desktop files are not touched.

## What works today

- **Library** — grid of imported photos with thumbnails, OCR status chips
  (Pending / Indexing / Indexed / OCR failed) and text snippets. Import via
  a bottom sheet (gallery multi-select or camera capture); a progress banner
  shows import/OCR state with pause/resume.
- **Import** — files are copied into private app storage, SHA-256
  deduplicated, capped at 50 MB, EXIF-rotated and thumbnailed at 320px. One
  bad file never aborts the rest of the import. A 64-bit average hash is
  computed per photo for look-alike grouping.
- **On-device OCR** — ML Kit bundled models (Latin, Devanagari, Japanese,
  Korean, Chinese scripts selectable in Settings). Results and text blocks
  are stored in local SQLite; pending work is recovered after a crash.
  Automatic OCR after import can be toggled; the serial queue can be paused,
  resumed, retried, or fully re-indexed from Settings → Indexing.
- **Search** — local FTS5 with LIKE fallback, modes *Everything / Written
  text / File name*, plus the desktop-compatible operators `in:folder`,
  `after:YYYY-MM`, `before:YYYY-MM` and `"quoted phrases"`. Folder/date
  filter bottom sheet, saved searches, and highlighted snippets in results
  and in the detail view.
- **Detail** — full photo, metadata, recognised text (monospace, highlighted
  hits, copy-to-clipboard), tags (add/remove), retry OCR, and delete
  (removes only the app-owned copy, never the gallery original).
- **Groups** — on-device look-alike clustering from the stored average
  hashes (bursts, duplicates, same scene). Threshold is configurable in
  Settings → Visual search; custom group names survive a rebuild.
- **Settings** — a hub with full-screen sub-screens matching the desktop
  settings contract: Visual search, Folders, Indexing, General (appearance
  System/Light/Dark + automatic OCR), Language & region (OCR scripts),
  Account, About (version, licenses) and Advanced (reset settings, erase
  library). Dark is the default appearance.
- **Account (optional)** — Supabase email/password sign-in (with password
  reset) reachable from Settings → Account. It is only enabled when the
  build is configured (see below); without it the app runs fully on-device
  in local-only mode. There is no forced sign-in gate, and signing in never
  uploads the library.

## Planned (marked in-app, not implemented)

- Search by meaning (semantic/embeddings), face search, CLIP visual search
  and search-by-image
- Cloud features: Jina ranking, cloud OCR, gallery sharing, device sync,
  and the optional REST backend client (`API_CONTRACT.md`)
- Background indexing while the app is closed, folder watching/aliases,
  diagnostics export, additional interface languages and RTL layouts

## Run it

Prerequisites: Flutter 3.41+ (stable), Android Studio + SDK 37, JDK 17.
For iOS you additionally need a **Mac with Xcode** — iOS cannot be built on
Windows/Linux.

```powershell
cd "Snapfind Mobile"
flutter pub get
flutter analyze
flutter test
flutter run                      # Android emulator/device, or Windows/Chrome for UI checks
flutter build apk --debug        # debug APK in build\app\outputs\flutter-apk\
```

Optional Supabase (never commit keys; the anon/publishable key is a public
client key, a service-role key must never be embedded):

```powershell
flutter run --dart-define=SUPABASE_URL=https://<project>.supabase.co --dart-define=SUPABASE_ANON_KEY=<key>
```

## Layout

```
lib/
  main.dart                 Supabase (optional), SharedPreferences, provider tree, MaterialApp
  src/config/               compile-time config (dart-define keys)
  src/models/               ImageRecord, tags, OCR scripts/results, search filters, groups
  src/services/             DatabaseHelper (SQLite/FTS5), ImageStoreService
                            (import/dedupe/thumbnail/ahash), OcrService (ML Kit),
                            MediaPicker, GroupsService, SnapFindApiClient (optional REST)
  src/state/                SettingsProvider, LibraryProvider, SearchProvider,
                            GroupsProvider, AuthProvider
  src/screens/              splash, onboarding, root shell (Library/Search/Groups/Settings
                            tabs), library, search, groups, group detail, photo detail,
                            auth, settings hub + settings/ sub-screens
  src/widgets/              ImageCard, badges, settings cards, filter sheet, group dialogs
  src/theme/                SnapFind design tokens (library + settings palettes) and themes
  src/utils/                search-query parser, highlighting, formatting
test/                       utils, database (FFI SQLite), services, providers, widget/app tests
```

## Platform notes

- **Android**: camera/gallery permissions are declared; gallery import uses
  the system photo picker. Release signing is still the default template
  (debug keys) — add a proper keystore before publishing.
- **iOS**: `NSCameraUsageDescription` / `NSPhotoLibraryUsageDescription`
  are set. Build only on macOS with Xcode; an Apple Developer account is
  needed for App Store/TestFlight distribution.
- **Windows/web (`flutter run -d windows`)**: sqflite and ML Kit are
  mobile-only; on desktop the app starts and shows the empty library, but
  import/OCR need a real Android/iOS device or emulator.
