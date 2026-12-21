import 'package:intl/intl.dart';

/// Relative time labels ("13d ago") used in photo cards.
String formatRelativeTime(int epochMs, {DateTime? now}) {
  final reference = now ?? DateTime.now();
  final then = DateTime.fromMillisecondsSinceEpoch(epochMs);
  final diff = reference.difference(then);
  if (diff.isNegative || diff.inSeconds < 45) return 'just now';
  if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
  if (diff.inHours < 24) return '${diff.inHours}h ago';
  if (diff.inDays < 30) return '${diff.inDays}d ago';
  if (diff.inDays < 365) return '${(diff.inDays / 30).floor()}mo ago';
  return '${(diff.inDays / 365).floor()}y ago';
}

String formatBytes(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
  if (bytes < 1024 * 1024 * 1024) {
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }
  return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
}

String formatDateTime(int epochMs) => DateFormat.yMMMd().add_jm().format(
  DateTime.fromMillisecondsSinceEpoch(epochMs),
);

String formatShortDate(int epochMs) =>
    DateFormat.yMMMd().format(DateTime.fromMillisecondsSinceEpoch(epochMs));
