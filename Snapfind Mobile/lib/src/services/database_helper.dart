import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';
import 'package:uuid/uuid.dart';

import '../models/image_group.dart';
import '../models/image_record.dart';
import '../models/ocr_result.dart';
import '../models/search_filters.dart';
import '../models/tag.dart';
import '../utils/search_query.dart';

/// Local SQLite store for SnapFind Mobile.
///
/// The schema mirrors the desktop SnapFind tables that matter for offline
/// search: `images`, `ocr_blocks`, `tags`, `image_tags`, `smart_collections`
/// and local groups. FTS5 is created when the device SQLite supports it and
/// falls back to LIKE queries when it does not (older Android builds).
class DatabaseHelper {
  DatabaseHelper({
    DatabaseFactory? factory,
    String? path,
    bool enableFts = true,
  }) : _factory = factory,
       _customPath = path,
       _enableFts = enableFts;

  final DatabaseFactory? _factory;
  final String? _customPath;
  final bool _enableFts;
  final Uuid _uuid = const Uuid();

  Database? _db;
  Future<Database>? _opening;
  bool _ftsAvailable = false;

  bool get ftsAvailable => _ftsAvailable;

  Future<Database> get database async {
    final existing = _db;
    if (existing != null) return existing;
    return open();
  }

  Future<Database> open() {
    final existing = _db;
    if (existing != null) return Future.value(existing);
    return _opening ??= _openDatabase();
  }

  Future<Database> _openDatabase() async {
    try {
      final dbPath =
          _customPath ?? p.join(await getDatabasesPath(), 'snapfind_mobile.db');
      final factory = _factory ?? databaseFactory;
      final db = await factory.openDatabase(
        dbPath,
        options: OpenDatabaseOptions(
          version: 1,
          onConfigure: (db) async {
            await db.execute('PRAGMA foreign_keys = ON');
          },
          onCreate: (db, version) async {
            await _createSchema(db);
          },
        ),
      );
      _db = db;

      await _tryCreateFts(db);

      // Recover work interrupted by a crash or the OS killing the app.
      await db.update(
        'images',
        {'ocr_status': ImageRecord.statusPending},
        where: 'ocr_status = ?',
        whereArgs: [ImageRecord.statusProcessing],
      );
      return db;
    } finally {
      _opening = null;
    }
  }

  Future<void> close() async {
    final opening = _opening;
    if (opening != null) {
      try {
        await opening;
      } catch (_) {
        // Opening failed; nothing to close.
      }
    }
    final db = _db;
    _db = null;
    _opening = null;
    if (db != null) await db.close();
  }

  Future<void> _createSchema(Database db) async {
    final statements = <String>[
      '''
      CREATE TABLE images (
        id TEXT PRIMARY KEY,
        file_path TEXT NOT NULL,
        thumbnail_path TEXT NOT NULL,
        file_name TEXT NOT NULL,
        folder_name TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'gallery',
        file_hash TEXT NOT NULL UNIQUE,
        file_size INTEGER NOT NULL DEFAULT 0,
        width INTEGER,
        height INTEGER,
        mime_type TEXT,
        ocr_status TEXT NOT NULL DEFAULT 'pending',
        ocr_text TEXT,
        ocr_error TEXT,
        ocr_block_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        indexed_at INTEGER,
        ahash TEXT
      )
      ''',
      'CREATE INDEX idx_images_ocr_status ON images(ocr_status)',
      'CREATE INDEX idx_images_created_at ON images(created_at)',
      'CREATE INDEX idx_images_folder ON images(folder_name)',
      '''
      CREATE TABLE ocr_blocks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
        block_index INTEGER NOT NULL,
        text TEXT NOT NULL,
        left REAL,
        top REAL,
        width REAL,
        height REAL
      )
      ''',
      'CREATE INDEX idx_ocr_blocks_image ON ocr_blocks(image_id)',
      '''
      CREATE TABLE tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT,
        created_at INTEGER NOT NULL
      )
      ''',
      'CREATE UNIQUE INDEX idx_tags_name ON tags(LOWER(name))',
      '''
      CREATE TABLE image_tags (
        image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
        tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (image_id, tag_id)
      )
      ''',
      '''
      CREATE TABLE smart_collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        query TEXT NOT NULL DEFAULT '',
        mode TEXT NOT NULL DEFAULT 'all',
        folder TEXT,
        created_at INTEGER NOT NULL
      )
      ''',
      '''
      CREATE TABLE image_groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
      ''',
      '''
      CREATE TABLE image_group_members (
        group_id TEXT NOT NULL REFERENCES image_groups(id) ON DELETE CASCADE,
        image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
        PRIMARY KEY (group_id, image_id)
      )
      ''',
      'CREATE INDEX idx_group_members_image ON image_group_members(image_id)',
    ];
    for (final statement in statements) {
      await db.execute(statement);
    }
  }

  Future<void> _tryCreateFts(Database db) async {
    if (!_enableFts) {
      _ftsAvailable = false;
      return;
    }
    try {
      await db.execute('''
        CREATE VIRTUAL TABLE IF NOT EXISTS images_fts USING fts5(
          file_name,
          ocr_text,
          folder_name,
          content='images',
          content_rowid='rowid',
          tokenize='unicode61'
        )
      ''');
      await db.execute('''
        CREATE TRIGGER IF NOT EXISTS images_ai AFTER INSERT ON images BEGIN
          INSERT INTO images_fts(rowid, file_name, ocr_text, folder_name)
          VALUES (new.rowid, new.file_name, COALESCE(new.ocr_text, ''), COALESCE(new.folder_name, ''));
        END
      ''');
      await db.execute('''
        CREATE TRIGGER IF NOT EXISTS images_ad AFTER DELETE ON images BEGIN
          INSERT INTO images_fts(images_fts, rowid, file_name, ocr_text, folder_name)
          VALUES ('delete', old.rowid, old.file_name, COALESCE(old.ocr_text, ''), COALESCE(old.folder_name, ''));
        END
      ''');
      await db.execute('''
        CREATE TRIGGER IF NOT EXISTS images_au AFTER UPDATE ON images BEGIN
          INSERT INTO images_fts(images_fts, rowid, file_name, ocr_text, folder_name)
          VALUES ('delete', old.rowid, old.file_name, COALESCE(old.ocr_text, ''), COALESCE(old.folder_name, ''));
          INSERT INTO images_fts(rowid, file_name, ocr_text, folder_name)
          VALUES (new.rowid, new.file_name, COALESCE(new.ocr_text, ''), COALESCE(new.folder_name, ''));
        END
      ''');
      // Rebuild in case rows existed from an earlier schema version.
      await db.execute("INSERT INTO images_fts(images_fts) VALUES('rebuild')");
      _ftsAvailable = true;
    } catch (_) {
      _ftsAvailable = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Images
  // ---------------------------------------------------------------------------

  Future<ImageRecord?> getImage(String id) async {
    final db = await database;
    final rows = await db.query(
      'images',
      where: 'id = ?',
      whereArgs: [id],
      limit: 1,
    );
    return rows.isEmpty ? null : ImageRecord.fromMap(rows.first);
  }

  Future<ImageRecord?> getImageByHash(String hash) async {
    final db = await database;
    final rows = await db.query(
      'images',
      where: 'file_hash = ?',
      whereArgs: [hash],
      limit: 1,
    );
    return rows.isEmpty ? null : ImageRecord.fromMap(rows.first);
  }

  Future<void> insertImage(ImageRecord image) async {
    final db = await database;
    await db.insert('images', image.toMap());
  }

  Future<List<ImageRecord>> listImages({
    int limit = 2000,
    int offset = 0,
  }) async {
    final db = await database;
    final rows = await db.query(
      'images',
      orderBy: 'created_at DESC, id ASC',
      limit: limit,
      offset: offset,
    );
    return rows.map(ImageRecord.fromMap).toList();
  }

  Future<List<ImageRecord>> listPendingOcr({int limit = 20}) async {
    final db = await database;
    final rows = await db.query(
      'images',
      where: 'ocr_status IN (?, ?)',
      whereArgs: [ImageRecord.statusPending, ImageRecord.statusProcessing],
      orderBy: 'created_at ASC',
      limit: limit,
    );
    return rows.map(ImageRecord.fromMap).toList();
  }

  Future<void> updateImageOcrStatus(String id, String status) async {
    final db = await database;
    final values = <String, Object?>{'ocr_status': status};
    if (status == ImageRecord.statusPending) {
      values['ocr_error'] = null;
    }
    await db.update('images', values, where: 'id = ?', whereArgs: [id]);
  }

  Future<void> saveOcrResult(
    String imageId, {
    required String text,
    required List<OcrBlockRow> blocks,
  }) async {
    final db = await database;
    final now = DateTime.now().millisecondsSinceEpoch;
    await db.transaction((txn) async {
      await txn.update(
        'images',
        {
          'ocr_status': ImageRecord.statusDone,
          'ocr_text': text,
          'ocr_error': null,
          'ocr_block_count': blocks.length,
          'indexed_at': now,
        },
        where: 'id = ?',
        whereArgs: [imageId],
      );
      await txn.delete(
        'ocr_blocks',
        where: 'image_id = ?',
        whereArgs: [imageId],
      );
      for (var i = 0; i < blocks.length; i++) {
        await txn.insert('ocr_blocks', {
          'image_id': imageId,
          'block_index': i,
          ...blocks[i].toMap(),
        });
      }
    });
  }

  Future<void> markOcrFailed(String imageId, String error) async {
    final db = await database;
    final clipped = error.length > 300 ? error.substring(0, 300) : error;
    await db.update(
      'images',
      {
        'ocr_status': ImageRecord.statusFailed,
        'ocr_error': clipped,
        'ocr_block_count': 0,
      },
      where: 'id = ?',
      whereArgs: [imageId],
    );
  }

  Future<List<OcrBlockRow>> listOcrBlocks(String imageId) async {
    final db = await database;
    final rows = await db.query(
      'ocr_blocks',
      where: 'image_id = ?',
      whereArgs: [imageId],
      orderBy: 'block_index ASC',
    );
    return rows
        .map(
          (row) => OcrBlockRow(
            text: (row['text'] as String?) ?? '',
            left: (row['left'] as num?)?.toDouble(),
            top: (row['top'] as num?)?.toDouble(),
            width: (row['width'] as num?)?.toDouble(),
            height: (row['height'] as num?)?.toDouble(),
          ),
        )
        .toList();
  }

  /// Marks every image for a fresh OCR pass. Returns how many were queued.
  Future<int> resetAllOcr() async {
    final db = await database;
    return db.transaction((txn) async {
      await txn.delete('ocr_blocks');
      return txn.update('images', {
        'ocr_status': ImageRecord.statusPending,
        'ocr_text': null,
        'ocr_error': null,
        'ocr_block_count': 0,
        'indexed_at': null,
      });
    });
  }

  Future<int> markFailedOcrPending() async {
    final db = await database;
    return db.update(
      'images',
      {'ocr_status': ImageRecord.statusPending, 'ocr_error': null},
      where: 'ocr_status = ?',
      whereArgs: [ImageRecord.statusFailed],
    );
  }

  Future<void> deleteImage(String id) async {
    final db = await database;
    await db.delete('images', where: 'id = ?', whereArgs: [id]);
  }

  Future<int> deleteAllImages() async {
    final db = await database;
    return db.transaction((txn) async {
      await txn.delete('image_group_members');
      await txn.delete('image_groups');
      await txn.delete('image_tags');
      await txn.delete('tags');
      await txn.delete('ocr_blocks');
      return txn.delete('images');
    });
  }

  Future<LibraryStats> getStats() async {
    final db = await database;
    final rows = await db.rawQuery('''
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN ocr_status = 'done' THEN 1 ELSE 0 END), 0) AS searchable,
        COALESCE(SUM(CASE WHEN ocr_status IN ('pending', 'processing') THEN 1 ELSE 0 END), 0) AS pending,
        COALESCE(SUM(CASE WHEN ocr_status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
        COALESCE(SUM(CASE WHEN ocr_text IS NOT NULL AND TRIM(ocr_text) <> '' THEN 1 ELSE 0 END), 0) AS with_text,
        COALESCE(SUM(file_size), 0) AS total_bytes,
        COUNT(DISTINCT folder_name) AS folder_count
      FROM images
    ''');
    if (rows.isEmpty) return LibraryStats.empty;
    final row = rows.first;
    return LibraryStats(
      total: _asInt(row['total']),
      searchable: _asInt(row['searchable']),
      pending: _asInt(row['pending']),
      failed: _asInt(row['failed']),
      withText: _asInt(row['with_text']),
      totalBytes: _asInt(row['total_bytes']),
      folderCount: _asInt(row['folder_count']),
    );
  }

  Future<List<FolderSummary>> listFolders() async {
    final db = await database;
    final rows = await db.rawQuery('''
      SELECT folder_name AS name, COUNT(*) AS image_count,
             COALESCE(SUM(file_size), 0) AS total_bytes
      FROM images
      GROUP BY folder_name
      ORDER BY image_count DESC, folder_name COLLATE NOCASE ASC
    ''');
    return rows
        .map(
          (row) => FolderSummary(
            name: (row['name'] as String?) ?? '',
            imageCount: _asInt(row['image_count']),
            totalBytes: _asInt(row['total_bytes']),
          ),
        )
        .toList();
  }

  Future<List<String>> listFolderNames() async {
    final folders = await listFolders();
    return folders
        .map((folder) => folder.name)
        .where((name) => name.isNotEmpty)
        .toList();
  }

  // ---------------------------------------------------------------------------
  // Search
  // ---------------------------------------------------------------------------

  Future<List<ImageRecord>> searchImages({
    required ParsedQuery query,
    SearchMode mode = SearchMode.all,
    SearchFilters filters = const SearchFilters(),
    int limit = 200,
  }) async {
    final db = await database;
    final conditions = <String>[];
    final args = <Object?>[];

    if (filters.folder != null && filters.folder!.isNotEmpty) {
      conditions.add('i.folder_name = ?');
      args.add(filters.folder);
    }
    if (query.folder != null && query.folder!.isNotEmpty) {
      conditions.add("LOWER(i.folder_name) LIKE ? ESCAPE '\\'");
      args.add('%${_escapeLike(query.folder!.toLowerCase())}%');
    }
    if (query.after != null) {
      conditions.add('i.created_at >= ?');
      args.add(query.after!.millisecondsSinceEpoch);
    }
    if (query.before != null) {
      conditions.add('i.created_at < ?');
      args.add(query.before!.millisecondsSinceEpoch);
    }
    if (filters.after != null) {
      conditions.add('i.created_at >= ?');
      args.add(filters.after);
    }
    if (filters.before != null) {
      conditions.add('i.created_at <= ?');
      args.add(filters.before);
    }

    if (query.terms.isEmpty) {
      final where = conditions.isEmpty
          ? ''
          : 'WHERE ${conditions.join(' AND ')}';
      final rows = await db.rawQuery(
        'SELECT i.* FROM images i $where ORDER BY i.created_at DESC LIMIT ?',
        [...args, limit],
      );
      return rows.map(ImageRecord.fromMap).toList();
    }

    if (_ftsAvailable) {
      final match = _buildFtsMatch(query.terms, mode);
      if (match != null) {
        try {
          final filterSql = conditions.isEmpty
              ? ''
              : 'AND ${conditions.join(' AND ')}';
          final rows = await db.rawQuery(
            'SELECT i.* FROM images i '
            'JOIN images_fts f ON f.rowid = i.rowid '
            'WHERE images_fts MATCH ? $filterSql '
            'ORDER BY bm25(images_fts), i.created_at DESC LIMIT ?',
            [match, ...args, limit],
          );
          return rows.map(ImageRecord.fromMap).toList();
        } catch (_) {
          // Malformed FTS expression or missing module: use LIKE fallback.
        }
      }
    }

    return _searchLike(
      db,
      terms: query.terms,
      mode: mode,
      baseConditions: conditions,
      baseArgs: args,
      limit: limit,
    );
  }

  /// Column filter is applied per term so the syntax stays valid FTS5.
  String? _buildFtsMatch(List<QueryTerm> terms, SearchMode mode) {
    final column = switch (mode) {
      SearchMode.text => 'ocr_text : ',
      SearchMode.filename => 'file_name : ',
      SearchMode.all => '',
    };
    final parts = <String>[];
    for (var i = 0; i < terms.length; i++) {
      final term = terms[i];
      final escaped = term.text.replaceAll('"', '""');
      final isPrefix = !term.isPhrase && i == terms.length - 1;
      parts.add('$column"$escaped"${isPrefix ? '*' : ''}');
    }
    if (parts.isEmpty) return null;
    return parts.join(' AND ');
  }

  Future<List<ImageRecord>> _searchLike(
    Database db, {
    required List<QueryTerm> terms,
    required SearchMode mode,
    required List<String> baseConditions,
    required List<Object?> baseArgs,
    required int limit,
  }) async {
    final conditions = List<String>.from(baseConditions);
    final args = List<Object?>.from(baseArgs);
    for (final term in terms) {
      final pattern = '%${_escapeLike(term.text)}%';
      switch (mode) {
        case SearchMode.text:
          conditions.add("COALESCE(i.ocr_text, '') LIKE ? ESCAPE '\\'");
          args.add(pattern);
        case SearchMode.filename:
          conditions.add("i.file_name LIKE ? ESCAPE '\\'");
          args.add(pattern);
        case SearchMode.all:
          conditions.add(
            "(i.file_name LIKE ? ESCAPE '\\' OR COALESCE(i.ocr_text, '') LIKE ? ESCAPE '\\' "
            "OR i.folder_name LIKE ? ESCAPE '\\')",
          );
          args.addAll([pattern, pattern, pattern]);
      }
    }
    final where = conditions.isEmpty ? '' : 'WHERE ${conditions.join(' AND ')}';
    final rows = await db.rawQuery(
      'SELECT i.* FROM images i $where ORDER BY i.created_at DESC LIMIT ?',
      [...args, limit],
    );
    return rows.map(ImageRecord.fromMap).toList();
  }

  String _escapeLike(String value) => value
      .replaceAll(r'\', r'\\')
      .replaceAll('%', r'\%')
      .replaceAll('_', r'\_');

  // ---------------------------------------------------------------------------
  // Tags
  // ---------------------------------------------------------------------------

  Future<List<TagRecord>> listTagsForImage(String imageId) async {
    final db = await database;
    final rows = await db.rawQuery(
      'SELECT t.* FROM tags t JOIN image_tags it ON it.tag_id = t.id '
      'WHERE it.image_id = ? ORDER BY t.name COLLATE NOCASE ASC',
      [imageId],
    );
    return rows.map(TagRecord.fromMap).toList();
  }

  Future<List<TagRecord>> addTagToImage(String imageId, String rawName) async {
    final name = rawName.trim();
    if (name.isEmpty) return listTagsForImage(imageId);
    if (name.length > 64) {
      throw ArgumentError('Tag names are limited to 64 characters.');
    }
    final db = await database;
    await db.transaction((txn) async {
      final existing = await txn.query(
        'tags',
        where: 'LOWER(name) = LOWER(?)',
        whereArgs: [name],
        limit: 1,
      );
      String tagId;
      if (existing.isNotEmpty) {
        tagId = existing.first['id'] as String;
      } else {
        tagId = _uuid.v4();
        await txn.insert('tags', {
          'id': tagId,
          'name': name,
          'created_at': DateTime.now().millisecondsSinceEpoch,
        });
      }
      await txn.insert('image_tags', {
        'image_id': imageId,
        'tag_id': tagId,
      }, conflictAlgorithm: ConflictAlgorithm.ignore);
    });
    return listTagsForImage(imageId);
  }

  Future<void> removeTagFromImage(String imageId, String tagId) async {
    final db = await database;
    await db.transaction((txn) async {
      await txn.delete(
        'image_tags',
        where: 'image_id = ? AND tag_id = ?',
        whereArgs: [imageId, tagId],
      );
      final remaining = await txn.rawQuery(
        'SELECT COUNT(*) AS c FROM image_tags WHERE tag_id = ?',
        [tagId],
      );
      if (_asInt(remaining.first['c']) == 0) {
        await txn.delete('tags', where: 'id = ?', whereArgs: [tagId]);
      }
    });
  }

  Future<List<TagWithCount>> listTagsWithCount() async {
    final db = await database;
    final rows = await db.rawQuery('''
      SELECT t.*, COUNT(it.image_id) AS image_count
      FROM tags t
      JOIN image_tags it ON it.tag_id = t.id
      GROUP BY t.id
      ORDER BY image_count DESC, t.name COLLATE NOCASE ASC
    ''');
    return rows
        .map(
          (row) => TagWithCount(
            tag: TagRecord.fromMap(row),
            imageCount: _asInt(row['image_count']),
          ),
        )
        .toList();
  }

  // ---------------------------------------------------------------------------
  // Smart collections (saved searches)
  // ---------------------------------------------------------------------------

  Future<List<SmartCollection>> listSmartCollections() async {
    final db = await database;
    final rows = await db.query(
      'smart_collections',
      orderBy: 'created_at DESC',
    );
    return rows.map(SmartCollection.fromMap).toList();
  }

  Future<SmartCollection> createSmartCollection({
    required String name,
    required String query,
    required String mode,
    String? folder,
  }) async {
    final db = await database;
    final collection = SmartCollection(
      id: _uuid.v4(),
      name: name.trim(),
      query: query,
      mode: mode,
      folder: folder,
      createdAt: DateTime.now().millisecondsSinceEpoch,
    );
    await db.insert('smart_collections', {
      'id': collection.id,
      'name': collection.name,
      'query': collection.query,
      'mode': collection.mode,
      'folder': collection.folder,
      'created_at': collection.createdAt,
    });
    return collection;
  }

  Future<void> deleteSmartCollection(String id) async {
    final db = await database;
    await db.delete('smart_collections', where: 'id = ?', whereArgs: [id]);
  }

  // ---------------------------------------------------------------------------
  // Local look-alike groups
  // ---------------------------------------------------------------------------

  Future<List<ImageGroup>> listGroups() async {
    final db = await database;
    final groupRows = await db.query(
      'image_groups',
      orderBy: 'created_at ASC, name COLLATE NOCASE ASC',
    );
    final groups = <ImageGroup>[];
    for (final row in groupRows) {
      final memberRows = await db.rawQuery(
        'SELECT i.* FROM images i '
        'JOIN image_group_members m ON m.image_id = i.id '
        'WHERE m.group_id = ? ORDER BY i.created_at DESC',
        [row['id']],
      );
      groups.add(
        ImageGroup(
          id: row['id'] as String,
          name: row['name'] as String,
          createdAt: _asInt(row['created_at']),
          images: memberRows.map(ImageRecord.fromMap).toList(),
        ),
      );
    }
    return groups;
  }

  Future<void> replaceGroups(List<GroupWrite> groups) async {
    final db = await database;
    await db.transaction((txn) async {
      await txn.delete('image_group_members');
      await txn.delete('image_groups');
      for (final group in groups) {
        await txn.insert('image_groups', {
          'id': group.id,
          'name': group.name,
          'created_at': group.createdAt,
        });
        for (final imageId in group.imageIds) {
          await txn.insert('image_group_members', {
            'group_id': group.id,
            'image_id': imageId,
          }, conflictAlgorithm: ConflictAlgorithm.ignore);
        }
      }
    });
  }

  Future<void> renameGroup(String id, String name) async {
    final db = await database;
    await db.update(
      'image_groups',
      {'name': name.trim()},
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<void> deleteGroup(String id) async {
    final db = await database;
    await db.delete('image_groups', where: 'id = ?', whereArgs: [id]);
  }

  Future<void> clearGroups() async {
    final db = await database;
    await db.transaction((txn) async {
      await txn.delete('image_group_members');
      await txn.delete('image_groups');
    });
  }

  int _asInt(Object? value) {
    if (value is int) return value;
    if (value is num) return value.toInt();
    if (value is String) return int.tryParse(value) ?? 0;
    return 0;
  }
}
