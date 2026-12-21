import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:image/image.dart' as img;
import 'package:path/path.dart' as p;
import 'package:uuid/uuid.dart';

import '../models/image_record.dart';
import 'database_helper.dart';
import 'media_picker.dart';

class ImportOutcome {
  ImportOutcome();

  final List<ImageRecord> imported = [];
  int duplicates = 0;
  int skipped = 0;
  final List<String> errors = [];

  int get importedCount => imported.length;
  bool get hasFailures => errors.isNotEmpty || skipped > 0;
}

/// Imports picked photos into private app storage.
///
/// For each file: SHA-256 dedupe, copy into `library/images`, build a 320px
/// thumbnail and a 64-bit average hash for look-alike grouping. One bad file
/// never aborts the rest of the import.
class ImageStoreService {
  ImageStoreService({
    required this.db,
    required Directory imagesDir,
    required Directory thumbsDir,
  }) : imagesDir = imagesDir,
       thumbsDir = thumbsDir;

  static const int maxFileBytes = 50 * 1024 * 1024;
  static const int thumbnailWidth = 320;

  final DatabaseHelper db;
  final Directory imagesDir;
  final Directory thumbsDir;
  final Uuid _uuid = const Uuid();

  Future<ImportOutcome> importFiles(
    List<PickedMedia> files, {
    required String source,
    required String folderName,
    void Function(int processed, int total)? onProgress,
  }) async {
    final outcome = ImportOutcome();
    await imagesDir.create(recursive: true);
    await thumbsDir.create(recursive: true);

    for (var index = 0; index < files.length; index++) {
      final media = files[index];
      try {
        final record = await _importOne(
          media,
          source: source,
          folderName: folderName,
          outcome: outcome,
        );
        if (record != null) outcome.imported.add(record);
      } catch (error) {
        outcome.skipped++;
        outcome.errors.add('${media.name}: ${_shortError(error)}');
      } finally {
        onProgress?.call(index + 1, files.length);
      }
    }
    return outcome;
  }

  Future<ImageRecord?> _importOne(
    PickedMedia media, {
    required String source,
    required String folderName,
    required ImportOutcome outcome,
  }) async {
    final sourceFile = File(media.path);
    if (!await sourceFile.exists()) {
      outcome.skipped++;
      outcome.errors.add('${media.name}: file is no longer available');
      return null;
    }

    final stat = await sourceFile.stat();
    if (stat.size <= 0) {
      outcome.skipped++;
      outcome.errors.add('${media.name}: file is empty');
      return null;
    }
    if (stat.size > maxFileBytes) {
      outcome.skipped++;
      outcome.errors.add('${media.name}: larger than 50 MB');
      return null;
    }

    final digest = await sha256.bind(sourceFile.openRead()).first;
    final hash = digest.toString();
    if (await db.getImageByHash(hash) != null) {
      outcome.duplicates++;
      return null;
    }

    final id = _uuid.v4();
    final extension = _safeExtension(
      media.name.isNotEmpty ? media.name : media.path,
    );
    final fileName = media.name.isNotEmpty
        ? media.name
        : p.basename(media.path);
    final destination = File(p.join(imagesDir.path, '$id$extension'));
    await sourceFile.copy(destination.path);

    final thumbnailFile = File(p.join(thumbsDir.path, '$id.jpg'));
    Map<String, Object?> analysis;
    try {
      analysis = await Isolate.run(
        () => _analyzeImage(destination.path, thumbnailFile.path),
      );
    } catch (_) {
      analysis = const {'ok': false};
    }

    final thumbOk = analysis['ok'] == true;
    final record = ImageRecord(
      id: id,
      filePath: destination.path,
      thumbnailPath: thumbOk ? thumbnailFile.path : destination.path,
      fileName: fileName,
      folderName: folderName,
      source: source,
      fileHash: hash,
      fileSize: stat.size,
      width: thumbOk ? analysis['width'] as int? : null,
      height: thumbOk ? analysis['height'] as int? : null,
      mimeType: _mimeFor(extension),
      ocrStatus: ImageRecord.statusPending,
      createdAt: stat.modified.millisecondsSinceEpoch,
      ahash: thumbOk ? analysis['ahash'] as String? : null,
    );
    await db.insertImage(record);
    return record;
  }

  /// Deletes the app-owned copies for [image]; originals are never touched.
  Future<void> deleteAssets(ImageRecord image) async {
    final root = imagesDir.parent.path;
    final paths = {image.filePath, image.thumbnailPath};
    for (final path in paths) {
      if (path.isEmpty) continue;
      if (!p.isWithin(root, path)) continue;
      final file = File(path);
      try {
        if (await file.exists()) await file.delete();
      } catch (_) {
        // A missing or locked cache file must not block library deletion.
      }
    }
  }

  Future<void> clearAllAssets() async {
    for (final dir in [imagesDir, thumbsDir]) {
      try {
        if (await dir.exists()) await dir.delete(recursive: true);
      } catch (_) {
        // Recreated below / on next import.
      }
      await dir.create(recursive: true);
    }
  }

  String _safeExtension(String name) {
    final ext = p.extension(name).toLowerCase();
    final allowed = {
      '.jpg',
      '.jpeg',
      '.png',
      '.webp',
      '.gif',
      '.bmp',
      '.heic',
      '.heif',
      '.tif',
      '.tiff',
    };
    return allowed.contains(ext) ? ext : '.jpg';
  }

  String? _mimeFor(String extension) => switch (extension) {
    '.jpg' || '.jpeg' => 'image/jpeg',
    '.png' => 'image/png',
    '.webp' => 'image/webp',
    '.gif' => 'image/gif',
    '.bmp' => 'image/bmp',
    '.heic' || '.heif' => 'image/heic',
    '.tif' || '.tiff' => 'image/tiff',
    _ => null,
  };

  String _shortError(Object error) {
    final text = error.toString().replaceFirst('Exception: ', '');
    return text.length > 140 ? '${text.substring(0, 140)}…' : text;
  }
}

/// Runs in a background isolate: decodes, normalises EXIF rotation, writes a
/// thumbnail and computes a 64-bit average hash.
Map<String, Object?> _analyzeImage(String sourcePath, String thumbnailPath) {
  try {
    final bytes = File(sourcePath).readAsBytesSync();
    var decoded = img.decodeImage(bytes);
    if (decoded == null) return const {'ok': false};
    decoded = img.bakeOrientation(decoded);

    final width = decoded.width;
    final height = decoded.height;

    final thumb = decoded.width > ImageStoreService.thumbnailWidth
        ? img.copyResize(
            decoded,
            width: ImageStoreService.thumbnailWidth,
            interpolation: img.Interpolation.average,
          )
        : decoded;
    final encoded = img.encodeJpg(thumb, quality: 78);
    File(thumbnailPath).writeAsBytesSync(encoded);

    final tiny = img.copyResize(
      decoded,
      width: 8,
      height: 8,
      interpolation: img.Interpolation.average,
    );
    final luminance = <double>[];
    for (var y = 0; y < 8; y++) {
      for (var x = 0; x < 8; x++) {
        luminance.add(tiny.getPixel(x, y).luminanceNormalized.toDouble());
      }
    }
    final average = luminance.reduce((a, b) => a + b) / luminance.length;
    final bits = StringBuffer();
    for (final value in luminance) {
      bits.write(value > average ? '1' : '0');
    }
    final bitString = bits.toString();
    final hex = StringBuffer();
    for (var i = 0; i < 64; i += 4) {
      hex.write(
        int.parse(bitString.substring(i, i + 4), radix: 2).toRadixString(16),
      );
    }

    return {
      'ok': true,
      'width': width,
      'height': height,
      'ahash': hex.toString(),
    };
  } catch (_) {
    return const {'ok': false};
  }
}

/// Exposes the image bytes signature for callers that do not need it.
typedef ImageBytes = Uint8List;
