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
  (Pending / Indexing / Indexed / OCR failed) and text snippets.
- **Import** — multi-select from gallery or capture with the camera.
  Files are copied into private app storage, SHA-256 deduplicated, capped
  at 50 MB, EXIF-rotated and thumbnailed (one bad file never aborts the
  rest of the import).
- **On-device OCR** — ML Kit bundled models (Latin, Devanagari, Japanese,
  Korean, Chinese scripts selectable in Settings). Results and text blocks
  are stored in local SQLite; pending work is recovered after a crash.
- **Search** — local FTS5 with LIKE fallback, modes *Everything / Written
  text / File name*, plus the desktop-compatible operators `in:folder`,
  `after:YYYY-MM`, `before:YYYY-MM` and `"quoted phrases"`. Matched terms
  are highlighted in the detail view.
- **Detail** — full photo, metadata, recognised text with copy-to-clipboard,
  tags (add/remove), delete (removes only the app-owned copy).
- **Settings** — dark mode, auto-OCR toggle, OCR scripts, thumbnail size,
  optional cloud-OCR preference, account entry, about/version.
- **Account (optional)** — Supabase email/password sign-in screen. It is
  only enabled when the build is configured (see below); without it the app
  runs fully on-device. There is no forced sign-in gate.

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
flutter build apk --release      # needs a signing config in android\app\build.gradle.kts
```

Optional Supabase (never commit keys; the anon/publishable key is a public
client key, a service-role key must never be embedded):

```powershell
flutter run --dart-define=SUPABASE_URL=https://<project>.supabase.co --dart-define=SUPABASE_ANON_KEY=<key>
```

## Layout

```
lib/
  main.dart                 routes: splash, library, search, settings, detail, auth
  src/config/               compile-time config (dart-define keys)
  src/models/               ImageRecord, tags, OCR scripts, search filters
  src/services/             DatabaseHelper (SQLite/FTS5), ImageStoreService
                            (import/dedupe/thumbnail), OcrService (ML Kit),
                            MediaPicker, API/export clients
  src/state/                AppState (library + import/OCR queue + search)
  src/screens/              splash, home, search, detail, settings, auth
  src/widgets/              ImageCard
  src/theme/                light/dark themes matching the desktop design
  src/utils/                search-query parser, highlighting, formatting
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
