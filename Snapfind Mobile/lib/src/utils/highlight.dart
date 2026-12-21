/// A piece of text that is either a normal run or a search hit.
class HighlightSegment {
  const HighlightSegment(this.text, {this.highlighted = false});

  final String text;
  final bool highlighted;

  @override
  bool operator ==(Object other) =>
      other is HighlightSegment &&
      other.text == text &&
      other.highlighted == highlighted;

  @override
  int get hashCode => Object.hash(text, highlighted);

  @override
  String toString() => highlighted ? '[$text]' : text;
}

/// Splits [text] into highlighted and plain segments for every term in [terms].
///
/// Matching is case-insensitive. Longer terms win so "bar chart" is highlighted
/// as one phrase instead of "bar" and "chart" separately.
List<HighlightSegment> highlightSegments(String text, List<String> terms) {
  final cleaned =
      terms.map((term) => term.trim()).where((term) => term.isNotEmpty).toList()
        ..sort((a, b) => b.length.compareTo(a.length));
  if (text.isEmpty || cleaned.isEmpty) {
    return text.isEmpty ? const [] : [HighlightSegment(text)];
  }

  final lowerText = text.toLowerCase();
  final lowerTerms = cleaned.map((term) => term.toLowerCase()).toList();

  final segments = <HighlightSegment>[];
  final buffer = StringBuffer();

  void flush() {
    if (buffer.isNotEmpty) {
      segments.add(HighlightSegment(buffer.toString()));
      buffer.clear();
    }
  }

  var index = 0;
  while (index < text.length) {
    String? matched;
    for (final term in lowerTerms) {
      if (lowerText.startsWith(term, index)) {
        matched = term;
        break;
      }
    }
    if (matched != null) {
      flush();
      segments.add(
        HighlightSegment(
          text.substring(index, index + matched.length),
          highlighted: true,
        ),
      );
      index += matched.length;
    } else {
      buffer.write(text[index]);
      index++;
    }
  }
  flush();
  return segments;
}

/// Builds a short excerpt around the first matching term for result cards.
String buildSnippet(
  String text,
  List<String> terms, {
  int maxLength = 160,
  int contextBefore = 48,
}) {
  final normalized = text.replaceAll(RegExp(r'\s+'), ' ').trim();
  if (normalized.isEmpty) return '';
  if (normalized.length <= maxLength) return normalized;

  final lower = normalized.toLowerCase();
  var firstHit = -1;
  var hitLength = 0;
  for (final term in terms) {
    final cleaned = term.trim().toLowerCase();
    if (cleaned.isEmpty) continue;
    final at = lower.indexOf(cleaned);
    if (at >= 0 && (firstHit < 0 || at < firstHit)) {
      firstHit = at;
      hitLength = cleaned.length;
    }
  }

  if (firstHit < 0) {
    return '${normalized.substring(0, maxLength).trimRight()}…';
  }

  var start = firstHit - contextBefore;
  if (start < 0) start = 0;
  var end = start + maxLength;
  if (end < firstHit + hitLength) {
    end = firstHit + hitLength;
  }
  if (end > normalized.length) {
    end = normalized.length;
    start = (end - maxLength).clamp(0, end);
  }
  final prefix = start > 0 ? '…' : '';
  final suffix = end < normalized.length ? '…' : '';
  return '$prefix${normalized.substring(start, end).trim()}$suffix';
}
