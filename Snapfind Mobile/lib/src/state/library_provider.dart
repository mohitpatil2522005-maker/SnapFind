import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../models/image_record.dart';
import '../models/tag.dart';
import '../services/database_helper.dart';
import '../services/image_store_service.dart';
import '../services/media_picker.dart';
import '../services/ocr_service.dart';
import 'settings_provider.dart';

/// Owns the imported photo library, storage, OCR queue and local stats.
class LibraryProvider extends ChangeNotifier {
  LibraryProvider({
    required this.db,
    required this.settings,
    MediaPicker? picker,
    OcrEngine? ocrEngine,
    Directory? libraryRoot,
  }) : _picker = picker ?? ImagePickerMediaPicker(),
       _ocrEngine = ocrEngine ?? MlKitOcrEngine(),
       _libraryRoot = libraryRoot;

  final DatabaseHelper db;
  final SettingsProvider settings;
  final MediaPicker _picker;
  final OcrEngine _ocrEngine;
  final Directory? _libraryRoot;

  ImageStoreService? _store;
  List<ImageRecord> _images = const [];
  List<FolderSummary> _folders = const [];
  LibraryStats _stats = LibraryStats.empty;

  bool _initializing = false;
  bool _initialized = false;
  bool _loading = false;
  bool _importing = false;
  int _importProcessed = 0;
  int _importTotal = 0;
  bool _ocrRunning = false;
  bool _ocrPaused = false;
  int _ocrProcessed = 0;
  int _ocrTotal = 0;
  String? _error;
  int _revision = 0;
  bool _disposed = false;
  Future<void>? _initFuture;
  Future<void>? _ocrFuture;
  OcrService? _ocrService;

  List<ImageRecord> get images => _images;
  List<FolderSummary> get folders => _folders;
  LibraryStats get stats => _stats;
  ImageStoreService? get store => _store;
  bool get isInitializing => _initializing;
  bool get initialized => _initialized;
  bool get isLoading => _loading;
  bool get isImporting => _importing;
  int get importProcessed => _importProcessed;
  int get importTotal => _importTotal;
  bool get isOcrRunning => _ocrRunning;
  bool get isOcrPaused => _ocrPaused;
  int get ocrProcessed => _ocrProcessed;
  int get ocrTotal => _ocrTotal;
  String? get error => _error;
  int get revision => _revision;
  bool get hasImages => _images.isNotEmpty;

  double? get importProgress => _importTotal <= 0
      ? null
      : (_importProcessed / _importTotal).clamp(0.0, 1.0);

  double? get ocrProgress =>
      _ocrTotal <= 0 ? null : (_ocrProcessed / _ocrTotal).clamp(0.0, 1.0);

  Future<void> initialize() {
    final existing = _initFuture;
    if (existing != null) return existing;
    final future = _initialize();
    _initFuture = future;
    return future;
  }

  Future<void> _initialize() async {
    _initializing = true;
    _error = null;
    _notify();
    try {
      await db.open();
      final root =
          _libraryRoot ??
          Directory(
            p.join((await getApplicationSupportDirectory()).path, 'library'),
          );
      _store = ImageStoreService(
        db: db,
        imagesDir: Directory(p.join(root.path, 'images')),
        thumbsDir: Directory(p.join(root.path, 'thumbs')),
      );
      _ocrService = OcrService(db: db, engine: _ocrEngine);
      await _reloadData();
      _initialized = true;
      _revision++;
      _notify();
      if (settings.autoOcr) {
        unawaited(processPendingOcr());
      }
    } catch (e) {
      _error = 'Could not open the local library: $e';
      _initFuture = null; // Allow the user to retry.
      _notify();
    } finally {
      _initializing = false;
      _notify();
    }
  }

  /// Re-reads images, folders and stats and bumps [revision] so dependent
  /// providers (search, groups) refresh.
  Future<void> refresh() async {
    if (_loading || !_initialized) return;
    _loading = true;
    _notify();
    try {
      await _reloadData();
      _revision++;
      _error = null;
    } catch (e) {
      _error = 'Could not refresh the library: $e';
    } finally {
      _loading = false;
      _notify();
    }
  }

  Future<void> _reloadData() async {
    _images = await db.listImages();
    _folders = await db.listFolders();
    _stats = await db.getStats();
  }

  Future<String?> importFromGallery() async {
    final files = await _picker.pickImages();
    if (files.isEmpty) return null;
    return _import(files, source: 'gallery', folderName: 'Gallery');
  }

  Future<String?> capturePhoto() async {
    final file = await _picker.capturePhoto();
    if (file == null) return null;
    return _import([file], source: 'camera', folderName: 'Camera');
  }

  Future<String?> _import(
    List<PickedMedia> files, {
    required String source,
    required String folderName,
  }) async {
    final store = _store;
    if (store == null) return 'Library is not ready yet. Please try again.';
    if (_importing) return 'An import is already running.';

    _importing = true;
    _importProcessed = 0;
    _importTotal = files.length;
    _error = null;
    _notify();

    ImportOutcome? outcome;
    String? failure;
    try {
      outcome = await store.importFiles(
        files,
        source: source,
        folderName: folderName,
        onProgress: (done, total) {
          _importProcessed = done;
          _importTotal = total;
          _notify();
        },
      );
    } catch (e) {
      failure = 'Import failed: $e';
    } finally {
      _importing = false;
      _importProcessed = 0;
      _importTotal = 0;
    }

    if (failure != null) {
      _error = failure;
      _notify();
      return failure;
    }

    final result = outcome!;
    try {
      await _reloadData();
      _revision++;
    } catch (e) {
      _error = 'Could not refresh the library: $e';
    }
    _notify();

    if (settings.autoOcr && result.imported.isNotEmpty) {
      unawaited(processPendingOcr());
    }

    final parts = <String>[
      '${result.importedCount} imported',
      if (result.duplicates > 0)
        '${result.duplicates} duplicate${result.duplicates == 1 ? '' : 's'} skipped',
      if (result.skipped > 0) '${result.skipped} skipped',
    ];
    return parts.join(' · ');
  }

  /// Processes pending images on-device. Safe to call repeatedly; one loop
  /// runs at a time. Pass [force] to ignore the auto-OCR preference (used by
  /// explicit "start / retry" buttons and tests).
  Future<void> processPendingOcr({bool force = false}) {
    if (!force && !settings.autoOcr) return Future.value();
    final existing = _ocrFuture;
    if (existing != null) return existing;
    final future = _processOcrLoop();
    _ocrFuture = future;
    return future;
  }

  Future<void> _processOcrLoop() async {
    final ocr = _ocrService;
    if (ocr == null) {
      _ocrFuture = null;
      return;
    }
    _ocrRunning = true;
    _ocrProcessed = 0;
    _ocrTotal = _stats.pending;
    _notify();

    try {
      while (!_ocrPaused) {
        final batch = await db.listPendingOcr(limit: 10);
        if (batch.isEmpty) break;
        if (_ocrTotal < _ocrProcessed + batch.length) {
          _ocrTotal = _ocrProcessed + batch.length;
        }
        final scripts = settings.ocrScripts;
        for (final image in batch) {
          if (_ocrPaused) break;
          try {
            await ocr.processImage(image, scripts);
          } catch (_) {
            // Never let one unexpected failure stall the queue.
            try {
              await db.markOcrFailed(image.id, 'Text recognition failed.');
            } catch (_) {}
          }
          _ocrProcessed++;
          _notify();
        }
        try {
          await _reloadData();
          _revision++;
        } catch (_) {}
        _notify();
      }
    } catch (_) {
      // Database closed or unexpected error: pending rows stay for retry.
    } finally {
      _ocrRunning = false;
      _ocrFuture = null;
      if (!_ocrPaused) {
        _ocrProcessed = 0;
        _ocrTotal = 0;
      }
      try {
        if (_initialized) {
          await _reloadData();
          _revision++;
        }
      } catch (_) {}
      _notify();
    }
  }

  /// Waits for the active OCR loop (if any) to finish. Useful in tests.
  Future<void> waitForOcr() async {
    final future = _ocrFuture;
    if (future != null) await future;
  }

  void pauseOcr() {
    if (!_ocrRunning) return;
    _ocrPaused = true;
    _notify();
  }

  Future<void> resumeOcr() {
    _ocrPaused = false;
    _notify();
    return processPendingOcr(force: true);
  }

  Future<void> retryFailedOcr() async {
    await db.markFailedOcrPending();
    await _reloadData();
    _revision++;
    _ocrPaused = false;
    _notify();
    await processPendingOcr(force: true);
  }

  Future<void> rebuildAllOcr() async {
    final pending = _ocrFuture;
    if (pending != null) {
      _ocrPaused = true;
      await pending;
    }
    await db.resetAllOcr();
    await _reloadData();
    _revision++;
    _ocrPaused = false;
    _notify();
    await processPendingOcr(force: true);
  }

  Future<void> retryOcrFor(String imageId) async {
    await db.updateImageOcrStatus(imageId, ImageRecord.statusPending);
    await _reloadData();
    _revision++;
    _ocrPaused = false;
    _notify();
    await processPendingOcr(force: true);
  }

  Future<bool> deleteImage(ImageRecord image) async {
    try {
      await db.deleteImage(image.id);
      final store = _store;
      if (store != null) await store.deleteAssets(image);
      await _reloadData();
      _revision++;
      _notify();
      return true;
    } catch (e) {
      _error = 'Could not delete the photo: $e';
      _notify();
      return false;
    }
  }

  Future<bool> eraseLibrary() async {
    try {
      final pending = _ocrFuture;
      if (pending != null) {
        _ocrPaused = true;
        await pending;
      }
      await db.deleteAllImages();
      final store = _store;
      if (store != null) await store.clearAllAssets();
      _ocrPaused = false;
      await _reloadData();
      _revision++;
      _notify();
      return true;
    } catch (e) {
      _error = 'Could not erase the library: $e';
      _notify();
      return false;
    }
  }

  Future<List<TagRecord>> listTags(String imageId) =>
      db.listTagsForImage(imageId);

  Future<List<TagRecord>> addTag(String imageId, String name) async {
    final tags = await db.addTagToImage(imageId, name);
    _notify();
    return tags;
  }

  Future<List<TagRecord>> removeTag(String imageId, String tagId) async {
    await db.removeTagFromImage(imageId, tagId);
    _notify();
    return db.listTagsForImage(imageId);
  }

  void clearError() {
    if (_error == null) return;
    _error = null;
    _notify();
  }

  void _notify() {
    if (_disposed) return;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _ocrPaused = true;
    unawaited(_ocrEngine.close());
    super.dispose();
  }
}
