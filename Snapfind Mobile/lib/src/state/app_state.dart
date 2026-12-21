import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/image_record.dart';
import '../models/ocr_script.dart';
import '../models/search_filters.dart';
import '../services/database_helper.dart';
import '../services/image_store_service.dart';
import '../services/media_picker.dart';
import '../services/ocr_service.dart';
import '../utils/search_query.dart';

/// App-wide state: local library, import + on-device OCR queue, search.
///
/// Everything runs on-device. Cloud features (Supabase gallery sharing,
/// Jina ranking, cloud OCR) are opt-in and not wired into this MVP flow;
/// see `AppConfig` for the compile-time keys they will need.
class AppState extends ChangeNotifier {
  AppState({
    DatabaseHelper? db,
    MediaPicker? picker,
    OcrEngine? ocrEngine,
    ImageStoreService? store,
  }) : _db = db ?? DatabaseHelper(),
       _picker = picker ?? ImagePickerMediaPicker(),
       _ocrEngine = ocrEngine ?? MlKitOcrEngine(),
       _injectedStore = store;

  final DatabaseHelper _db;
  final MediaPicker _picker;
  final OcrEngine _ocrEngine;
  final ImageStoreService? _injectedStore;
  ImageStoreService? _store;

  List<ImageRecord> _images = [];
  List<ImageRecord> _visible = [];
  bool _isLoading = false;
  bool _isImporting = false;
  String? _error;
  String _searchQuery = '';
  SearchMode _searchMode = SearchMode.all;
  bool _darkMode = false;
  bool _autoOcr = true;
  List<OcrScript> _ocrScripts = const [OcrScript.latin];
  bool _initialized = false;

  DatabaseHelper get db => _db;
  List<ImageRecord> get images => _images;

  /// Images currently shown (search results when a query is active).
  List<ImageRecord> get visibleImages => _visible;
  bool get isLoading => _isLoading;
  bool get isImporting => _isImporting;
  String? get error => _error;
  String get searchQuery => _searchQuery;
  SearchMode get searchMode => _searchMode;
  bool get darkMode => _darkMode;
  bool get autoOcr => _autoOcr;
  List<OcrScript> get ocrScripts => _ocrScripts;
  bool get hasImages => _images.isNotEmpty;
  bool get isSearching => _searchQuery.trim().isNotEmpty;
  bool get hasSearchResults => _visible.isNotEmpty;

  Future<void> initialize() async {
    if (_initialized) return;
    _initialized = true;
    _setLoading(true);
    try {
      await _db.open();
      _store = _injectedStore ?? await _createStore();
      await _loadPreferences();
      await loadImages();
      await processPendingOcr();
    } catch (e) {
      _setError('Failed to initialize: $e');
    } finally {
      _setLoading(false);
    }
  }

  Future<ImageStoreService> _createStore() async {
    final support = await getApplicationSupportDirectory();
    final root = Directory(p.join(support.path, 'library'));
    return ImageStoreService(
      db: _db,
      imagesDir: Directory(p.join(root.path, 'images')),
      thumbsDir: Directory(p.join(root.path, 'thumbs')),
    );
  }

  Future<void> _loadPreferences() async {
    final prefs = await SharedPreferences.getInstance();
    _darkMode = prefs.getBool('dark_mode') ?? false;
    _autoOcr = prefs.getBool('ocr_auto_process') ?? true;
    _ocrScripts = _readScripts(prefs.getString('ocr_scripts'));
    notifyListeners();
  }

  List<OcrScript> _readScripts(String? raw) {
    if (raw == null || raw.isEmpty) return const [OcrScript.latin];
    final scripts = raw
        .split(',')
        .map((id) => OcrScriptX.fromId(id.trim()))
        .whereType<OcrScript>()
        .toList();
    return scripts.isEmpty ? const [OcrScript.latin] : scripts;
  }

  Future<void> setDarkMode(bool value) async {
    _darkMode = value;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool('dark_mode', value);
  }

  Future<void> setAutoOcr(bool value) async {
    _autoOcr = value;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool('ocr_auto_process', value);
  }

  Future<void> setOcrScripts(List<OcrScript> scripts) async {
    _ocrScripts = scripts.isEmpty ? const [OcrScript.latin] : scripts;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      'ocr_scripts',
      _ocrScripts.map((s) => s.id).join(','),
    );
  }

  Future<void> loadImages() async {
    _setLoading(true);
    try {
      _images = await _db.listImages();
      _visible = _searchQuery.trim().isEmpty ? List.of(_images) : _visible;
      notifyListeners();
    } catch (e) {
      _setError('Failed to load images: $e');
    } finally {
      _setLoading(false);
    }
  }

  /// Imports picked gallery photos, copies them to private app storage,
  /// then runs on-device OCR (unless auto-OCR is off in Settings).
  /// Returns a short human-readable summary for a snackbar.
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

  Future<String> _import(
    List<PickedMedia> files, {
    required String source,
    required String folderName,
  }) async {
    final store = _store;
    if (store == null) return 'Library is not ready yet. Please retry.';
    _isImporting = true;
    notifyListeners();
    try {
      final outcome = await store.importFiles(
        files,
        source: source,
        folderName: folderName,
      );
      if (_autoOcr) {
        final ocr = OcrService(db: _db, engine: _ocrEngine);
        for (final image in outcome.imported) {
          await ocr.processImage(image, _ocrScripts);
        }
      }
      await loadImages();
      final parts = <String>[
        '${outcome.importedCount} imported',
        if (outcome.duplicates > 0)
          '${outcome.duplicates} duplicate(s) skipped',
        if (outcome.skipped > 0) '${outcome.skipped} skipped',
      ];
      return parts.join(' · ');
    } catch (e) {
      _setError('Import failed: $e');
      return 'Import failed: $e';
    } finally {
      _isImporting = false;
      notifyListeners();
    }
  }

  /// Processes queued images (e.g. left pending after a crash).
  Future<void> processPendingOcr() async {
    if (!_autoOcr) return;
    try {
      final pending = await _db.listPendingOcr(limit: 100);
      if (pending.isEmpty) return;
      final ocr = OcrService(db: _db, engine: _ocrEngine);
      for (final image in pending) {
        await ocr.processImage(image, _ocrScripts);
      }
      await loadImages();
    } catch (_) {
      // A failed background pass must not block app start; images stay
      // pending and are retried on the next launch/import.
    }
  }

  Future<void> search(String query, {SearchMode? mode}) async {
    _searchQuery = query;
    if (mode != null) _searchMode = mode;
    notifyListeners();
    if (query.trim().isEmpty) {
      _visible = List.of(_images);
      notifyListeners();
      return;
    }
    try {
      _visible = await _db.searchImages(
        query: parseSearchQuery(query.trim()),
        mode: _searchMode,
      );
    } catch (e) {
      _setError('Search failed: $e');
    }
    notifyListeners();
  }

  Future<void> deleteImage(String imageId) async {
    _setLoading(true);
    try {
      final existing = _images.where((img) => img.id == imageId).firstOrNull;
      await _db.deleteImage(imageId);
      if (existing != null && _store != null) {
        await _store!.deleteAssets(existing);
      }
      _images.removeWhere((img) => img.id == imageId);
      _visible.removeWhere((img) => img.id == imageId);
      notifyListeners();
    } catch (e) {
      _setError('Failed to delete image: $e');
    } finally {
      _setLoading(false);
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }

  void _setLoading(bool loading) {
    _isLoading = loading;
    notifyListeners();
  }

  void _setError(String message) {
    _error = message;
    notifyListeners();
  }
}
