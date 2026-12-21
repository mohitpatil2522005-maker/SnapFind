/// A recognised text block with its bounding box, persisted per image.
class OcrBlockRow {
  const OcrBlockRow({
    required this.text,
    this.left,
    this.top,
    this.width,
    this.height,
  });

  final String text;
  final double? left;
  final double? top;
  final double? width;
  final double? height;

  Map<String, Object?> toMap() => {
    'text': text,
    'left': left,
    'top': top,
    'width': width,
    'height': height,
  };
}
