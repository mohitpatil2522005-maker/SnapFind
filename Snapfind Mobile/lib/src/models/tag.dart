class TagRecord {
  const TagRecord({
    required this.id,
    required this.name,
    required this.createdAt,
    this.color,
  });

  final String id;
  final String name;
  final String? color;
  final int createdAt;

  factory TagRecord.fromMap(Map<String, Object?> map) => TagRecord(
    id: map['id'] as String,
    name: map['name'] as String,
    color: map['color'] as String?,
    createdAt: (map['created_at'] as int?) ?? 0,
  );
}

class TagWithCount {
  const TagWithCount({required this.tag, required this.imageCount});

  final TagRecord tag;
  final int imageCount;
}

class SmartCollection {
  const SmartCollection({
    required this.id,
    required this.name,
    required this.query,
    required this.mode,
    required this.createdAt,
    this.folder,
  });

  final String id;
  final String name;
  final String query;
  final String mode;
  final String? folder;
  final int createdAt;

  factory SmartCollection.fromMap(Map<String, Object?> map) => SmartCollection(
    id: map['id'] as String,
    name: map['name'] as String,
    query: (map['query'] as String?) ?? '',
    mode: (map['mode'] as String?) ?? 'all',
    folder: map['folder'] as String?,
    createdAt: (map['created_at'] as int?) ?? 0,
  );
}
