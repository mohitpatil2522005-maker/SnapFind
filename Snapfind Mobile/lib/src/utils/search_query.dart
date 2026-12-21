/// A single search term. Quoted phrases stay together as one phrase.
class QueryTerm {
  const QueryTerm(this.text, {this.isPhrase = false});

  final String text;
  final bool isPhrase;

  @override
  bool operator ==(Object other) =>
      other is QueryTerm && other.text == text && other.isPhrase == isPhrase;

  @override
  int get hashCode => Object.hash(text, isPhrase);
}

/// Result of parsing the user's search box.
///
/// Supported operators (matching the desktop app's search syntax):
/// `in:folder`, `after:YYYY-MM[-DD]`, `before:YYYY-MM[-DD]`.
/// Everything else is a text term; double quotes keep a phrase together.
class ParsedQuery {
  const ParsedQuery({
    this.terms = const [],
    this.folder,
    this.after,
    this.before,
  });

  final List<QueryTerm> terms;
  final String? folder;
  final DateTime? after;
  final DateTime? before;

  bool get isEmpty =>
      terms.isEmpty && folder == null && after == null && before == null;

  List<String> get highlightTerms =>
      terms.map((term) => term.text).where((term) => term.isNotEmpty).toList();

  ParsedQuery copyWith({
    List<QueryTerm>? terms,
    String? folder,
    DateTime? after,
    DateTime? before,
  }) => ParsedQuery(
    terms: terms ?? this.terms,
    folder: folder ?? this.folder,
    after: after ?? this.after,
    before: before ?? this.before,
  );
}

/// Parses [input] into structured terms and filters.
///
/// Invalid operator values degrade gracefully to ordinary text terms, so a
/// typo never makes search fail.
ParsedQuery parseSearchQuery(String input) {
  final terms = <QueryTerm>[];
  String? folder;
  DateTime? after;
  DateTime? before;

  final tokenPattern = RegExp(r'"([^"]+)"|(\S+)');
  for (final match in tokenPattern.allMatches(input.trim())) {
    final quoted = match.group(1);
    if (quoted != null) {
      final cleaned = quoted.trim();
      if (cleaned.isNotEmpty) terms.add(QueryTerm(cleaned, isPhrase: true));
      continue;
    }
    final token = match.group(2);
    if (token == null || token.isEmpty) continue;

    final lower = token.toLowerCase();
    if (lower.startsWith('in:') && token.length > 3) {
      folder = token.substring(3).trim();
      if (folder.isEmpty) folder = null;
      continue;
    }
    final afterMatch = RegExp(
      r'^(after|before):(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$',
      caseSensitive: false,
    ).firstMatch(token);
    if (afterMatch != null) {
      final isAfter = afterMatch.group(1)!.toLowerCase() == 'after';
      final year = int.parse(afterMatch.group(2)!);
      final month = afterMatch.group(3) != null
          ? int.tryParse(afterMatch.group(3)!)
          : null;
      final day = afterMatch.group(4) != null
          ? int.tryParse(afterMatch.group(4)!)
          : null;
      final parsed = _parseDateBound(
        year: year,
        month: month,
        day: day,
        startOfRange: isAfter,
      );
      if (parsed != null) {
        if (isAfter) {
          after = parsed;
        } else {
          before = parsed;
        }
        continue;
      }
      // Invalid date: fall through and search it as text.
    }

    terms.add(QueryTerm(token));
  }

  return ParsedQuery(
    terms: terms,
    folder: folder,
    after: after,
    before: before,
  );
}

DateTime? _parseDateBound({
  required int year,
  required int? month,
  required int? day,
  required bool startOfRange,
}) {
  if (year < 1970 || year > 9999) return null;
  if (month != null && (month < 1 || month > 12)) return null;
  if (day != null && (day < 1 || day > 31)) return null;

  if (day != null) {
    final start = DateTime(year, month ?? 1, day);
    if (start.year != year || start.month != (month ?? 1) || start.day != day) {
      return null;
    }
    return startOfRange ? start : start.add(const Duration(days: 1));
  }
  if (month != null) {
    final start = DateTime(year, month, 1);
    final end = DateTime(year, month + 1, 1);
    return startOfRange ? start : end;
  }
  final start = DateTime(year, 1, 1);
  final end = DateTime(year + 1, 1, 1);
  return startOfRange ? start : end;
}
