/// One row of the local `images` table.
///
/// Mirrors the desktop SnapFind `images` model closely enough that a future
/// sync/import mapping stays straightforward.
class ImageRecord {
  const ImageRecord({
    required this.id,
    required this.filePath,
    required this.thumbnailPath,
    required this.fileName,
    required this.folderName,
    required this.source,
    required this.fileHash,
    required this.fileSize,
    required this.ocrStatus,
    required this.createdAt,
    this.width,
    this.height,
    this.mimeType,
    this.ocrText,
    this.ocrError,
    this.ocrBlockCount = 0,
    this.indexedAt,
    this.ahash,
  });

  static const String statusPending = 'pending';
  static const String statusProcessing = 'processing';
  static const String statusDone = 'done';
  static const String statusFailed = 'failed';

  final String id;
  final String filePath;
  final String thumbnailPath;
  final String fileName;
  final String folderName;
  final String source;
  final String fileHash;
  final int fileSize;
  final int? width;
  final int? height;
  final String? mimeType;
  final String ocrStatus;
  final String? ocrText;
  final String? ocrError;
  final int ocrBlockCount;
  final int createdAt;
  final int? indexedAt;

  /// 64-bit average hash as 16 hex chars, used for on-device look-alike groups.
  final String? ahash;

  bool get hasText => ocrText != null && ocrText!.trim().isNotEmpty;
  bool get isSearchable => ocrStatus == statusDone;
  bool get isPendingOcr =>
      ocrStatus == statusPending || ocrStatus == statusProcessing;

  Map<String, Object?> toMap() => {
    'id': id,
    'file_path': filePath,
    'thumbnail_path': thumbnailPath,
    'file_name': fileName,
    'folder_name': folderName,
    'source': source,
    'file_hash': fileHash,
    'file_size': fileSize,
    'width': width,
    'height': height,
    'mime_type': mimeType,
    'ocr_status': ocrStatus,
    'ocr_text': ocrText,
    'ocr_error': ocrError,
    'ocr_block_count': ocrBlockCount,
    'created_at': createdAt,
    'indexed_at': indexedAt,
    'ahash': ahash,
  };

  factory ImageRecord.fromMap(Map<String, Object?> map) => ImageRecord(
    id: map['id'] as String,
    filePath: map['file_path'] as String,
    thumbnailPath: (map['thumbnail_path'] as String?) ?? '',
    fileName: map['file_name'] as String,
    folderName: (map['folder_name'] as String?) ?? '',
    source: (map['source'] as String?) ?? 'gallery',
    fileHash: map['file_hash'] as String,
    fileSize: (map['file_size'] as int?) ?? 0,
    width: map['width'] as int?,
    height: map['height'] as int?,
    mimeType: map['mime_type'] as String?,
    ocrStatus: (map['ocr_status'] as String?) ?? statusPending,
    ocrText: map['ocr_text'] as String?,
    ocrError: map['ocr_error'] as String?,
    ocrBlockCount: (map['ocr_block_count'] as int?) ?? 0,
    createdAt: (map['created_at'] as int?) ?? 0,
    indexedAt: map['indexed_at'] as int?,
    ahash: map['ahash'] as String?,
  );

  ImageRecord copyWith({
    String? id,
    String? filePath,
    String? thumbnailPath,
    String? fileName,
    String? folderName,
    String? source,
    String? fileHash,
    int? fileSize,
    int? width,
    int? height,
    String? mimeType,
    String? ocrStatus,
    String? ocrText,
    String? ocrError,
    int? ocrBlockCount,
    int? createdAt,
    int? indexedAt,
    String? ahash,
  }) => ImageRecord(
    id: id ?? this.id,
    filePath: filePath ?? this.filePath,
    thumbnailPath: thumbnailPath ?? this.thumbnailPath,
    fileName: fileName ?? this.fileName,
    folderName: folderName ?? this.folderName,
    source: source ?? this.source,
    fileHash: fileHash ?? this.fileHash,
    fileSize: fileSize ?? this.fileSize,
    width: width ?? this.width,
    height: height ?? this.height,
    mimeType: mimeType ?? this.mimeType,
    ocrStatus: ocrStatus ?? this.ocrStatus,
    ocrText: ocrText ?? this.ocrText,
    ocrError: ocrError ?? this.ocrError,
    ocrBlockCount: ocrBlockCount ?? this.ocrBlockCount,
    createdAt: createdAt ?? this.createdAt,
    indexedAt: indexedAt ?? this.indexedAt,
    ahash: ahash ?? this.ahash,
  );
}

class FolderSummary {
  const FolderSummary({
    required this.name,
    required this.imageCount,
    required this.totalBytes,
  });

  final String name;
  final int imageCount;
  final int totalBytes;
}

class LibraryStats {
  const LibraryStats({
    this.total = 0,
    this.searchable = 0,
    this.pending = 0,
    this.failed = 0,
    this.withText = 0,
    this.totalBytes = 0,
    this.folderCount = 0,
  });

  final int total;
  final int searchable;
  final int pending;
  final int failed;
  final int withText;
  final int totalBytes;
  final int folderCount;

  int get processed => searchable + failed;
  int get queued => pending;

  static const empty = LibraryStats();
}
