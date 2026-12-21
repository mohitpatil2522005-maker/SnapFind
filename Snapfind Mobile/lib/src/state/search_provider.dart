import 'dart:async';

import 'package:flutter/foundation.dart';

import '../models/image_record.dart';
import '../models/search_filters.dart';
import '../models/tag.dart';
import '../services/database_helper.dart';
import '../utils/search_query.dart';
import 'library_provider.dart';

/// Search state: query text, mode, filters, results and saved searches.
///
/// Re-runs the active search whenever the library revision changes (import,
/// delete, OCR result).
class SearchProvider extends ChangeNotifier {
  SearchProvider({required DatabaseHelper db, required LibraryProvider library})
    : _db = db,
      _library = library {
    _library.addListener(_onLibraryChanged);
    _libraryRevision = _library.revision;
    if (_libraryRevision > 0) {
      unawaited(_afterLibraryChanged());
    }
  }

  static const Duration debounceDelay = Duration(milliseconds: 280);

  final DatabaseHelper _db;
  final LibraryProvider _library;

  String _query = '';
  SearchMode _mode = SearchMode.all;
  SearchFilters _filters = const SearchFilters();
  List<ImageRecord> _results = const [];
  List<SmartCollection> _saved = const [];
  bool _searching = false;
  bool _savedLoaded = false;
  bool _disposed = false;
  String? _error;
  Timer? _debounce;
  int _requestId = 0;
  int _libraryRevision = 0;

  String get query => _query;
  SearchMode get mode => _mode;
  SearchFilters get filters => _filters;
  List<ImageRecord> get results => _results;
  List<SmartCollection> get saved => _saved;
  bool get isSearching => _searching;
  bool get isLoadingSaved => !_savedLoaded;
  String? get error => _error;

  ParsedQuery get parsedQuery => parseSearchQuery(_query.trim());
  List<String> get highlightTerms => parsedQuery.highlightTerms;
  bool get hasActiveQuery => _query.trim().isNotEmpty || _filters.hasAny;
  bool get hasResults => _results.isNotEmpty;

  void _onLibraryChanged() {
    final revision = _library.revision;
    if (revision == _libraryRevision) return;
    _libraryRevision = revision;
    if (revision == 0) return;
    unawaited(_afterLibraryChanged());
  }

  Future<void> _afterLibraryChanged() async {
    try {
      await _loadSaved();
    } catch (_) {}
    await _runSearch();
  }

  Future<void> _loadSaved() async {
    try {
      _saved = await _db.listSmartCollections();
      _savedLoaded = true;
      _error = null;
    } catch (e) {
      _error = 'Could not load saved searches: $e';
    }
    _notify();
  }

  /// Ensures saved searches and first results are loaded. Safe to call often.
  Future<void> ensureReady() async {
    if (!_savedLoaded) await _loadSaved();
    if (_libraryRevision > 0 && _results.isEmpty && !_searching) {
      await _runSearch();
    }
  }

  Future<void> setQuery(String value, {bool immediate = false}) async {
    _query = value;
    _debounce?.cancel();
    _notify();
    if (immediate) {
      await _runSearch();
      return;
    }
    _debounce = Timer(debounceDelay, () {
      unawaited(_runSearch());
    });
  }

  Future<void> submit() {
    _debounce?.cancel();
    return _runSearch();
  }

  Future<void> clearQuery() {
    _debounce?.cancel();
    _query = '';
    _notify();
    return _runSearch();
  }

  Future<void> setMode(SearchMode value) {
    if (_mode == value) return Future.value();
    _mode = value;
    _debounce?.cancel();
    _notify();
    return _runSearch();
  }

  Future<void> setFilters(SearchFilters value) {
    if (_filters == value) return Future.value();
    _filters = value;
    _debounce?.cancel();
    _notify();
    return _runSearch();
  }

  Future<void> clearFilters() => setFilters(const SearchFilters());

  Future<void> _runSearch() async {
    final request = ++_requestId;
    _searching = true;
    _error = null;
    _notify();
    try {
      final results = await _db.searchImages(
        query: parsedQuery,
        mode: _mode,
        filters: _filters,
      );
      if (request != _requestId) return;
      _results = results;
    } catch (e) {
      if (request != _requestId) return;
      _error = 'Search failed: $e';
    } finally {
      if (request == _requestId) {
        _searching = false;
        _notify();
      }
    }
  }

  Future<void> saveCurrent(String name) async {
    final trimmed = name.trim();
    if (trimmed.isEmpty) return;
    await _db.createSmartCollection(
      name: trimmed,
      query: _query.trim(),
      mode: _mode.id,
      folder: _filters.folder,
    );
    await _loadSaved();
  }

  Future<void> applySaved(SmartCollection collection) async {
    _debounce?.cancel();
    _query = collection.query;
    _mode = SearchModeX.fromId(collection.mode);
    _filters = SearchFilters(folder: collection.folder);
    _notify();
    await _runSearch();
  }

  Future<void> deleteSaved(String id) async {
    await _db.deleteSmartCollection(id);
    await _loadSaved();
  }

  void _notify() {
    if (_disposed) return;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _debounce?.cancel();
    _library.removeListener(_onLibraryChanged);
    super.dispose();
  }
}
