import 'image_record.dart';

/// A computed cluster of look-alike images.
class ImageGroup {
  const ImageGroup({
    required this.id,
    required this.name,
    required this.images,
    required this.createdAt,
  });

  final String id;
  final String name;
  final List<ImageRecord> images;
  final int createdAt;

  ImageGroup copyWith({String? name, List<ImageRecord>? images}) => ImageGroup(
    id: id,
    name: name ?? this.name,
    images: images ?? this.images,
    createdAt: createdAt,
  );
}

/// Input for replacing the stored groups atomically.
class GroupWrite {
  const GroupWrite({
    required this.id,
    required this.name,
    required this.imageIds,
    required this.createdAt,
  });

  final String id;
  final String name;
  final List<String> imageIds;
  final int createdAt;
}
