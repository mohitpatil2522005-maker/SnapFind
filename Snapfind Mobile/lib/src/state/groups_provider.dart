import 'dart:async';

import 'package:flutter/foundation.dart';

import '../models/image_group.dart';
import '../services/database_helper.dart';
import '../services/visual_groups_service.dart';
import 'library_provider.dart';
import 'settings_provider.dart';

/// Local look-alike photo groups computed from 64-bit average hashes.
class GroupsProvider extends ChangeNotifier {
  GroupsProvider({
    required DatabaseHelper db,
    required LibraryProvider library,
    required SettingsProvider settings,
  }) : _db = db,
       _library = library,
       _settings = settings {
    _library.addListener(_onLibraryChanged);
    _libraryRevision = _library.revision;
    if (_libraryRevision > 0) {
      unawaited(refresh());
    }
  }

  final DatabaseHelper _db;
  final LibraryProvider _library;
  final SettingsProvider _settings;

  List<ImageGroup> _groups = const [];
  bool _loaded = false;
  bool _rebuilding = false;
  bool _disposed = false;
  String? _error;
  int _libraryRevision = 0;

  List<ImageGroup> get groups => _groups;
  bool get loaded => _loaded;
  bool get isRebuilding => _rebuilding;
  String? get error => _error;
  int get thresholdBits => _settings.groupThresholdBits;
  bool get hasGroups => _groups.isNotEmpty;

  int get totalGroupedImages =>
      _groups.fold(0, (sum, group) => sum + group.images.length);

  void _onLibraryChanged() {
    final revision = _library.revision;
    if (revision == _libraryRevision) return;
    _libraryRevision = revision;
    if (revision == 0) return;
    unawaited(refresh());
  }

  Future<void> refresh() async {
    if (_disposed) return;
    try {
      _groups = await _db.listGroups();
      _loaded = true;
      _error = null;
    } catch (e) {
      _error = 'Could not load groups: $e';
    }
    _notify();
  }

  /// Rebuilds every group from the stored visual hashes using the threshold
  /// selected in Visual search settings.
  Future<int> rebuild() async {
    if (_rebuilding) return _groups.length;
    _rebuilding = true;
    _error = null;
    _notify();
    var count = _groups.length;
    try {
      _groups = await GroupsService(
        db: _db,
      ).rebuild(thresholdBits: _settings.groupThresholdBits);
      count = _groups.length;
      _loaded = true;
    } catch (e) {
      _error = 'Grouping failed: $e';
    } finally {
      _rebuilding = false;
      _notify();
    }
    return count;
  }

  Future<void> rename(String id, String name) async {
    final trimmed = name.trim();
    if (trimmed.isEmpty) return;
    await _db.renameGroup(id, trimmed);
    await refresh();
  }

  Future<void> delete(String id) async {
    await _db.deleteGroup(id);
    await refresh();
  }

  Future<void> clear() async {
    await _db.clearGroups();
    await refresh();
  }

  void _notify() {
    if (_disposed) return;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _library.removeListener(_onLibraryChanged);
    super.dispose();
  }
}
