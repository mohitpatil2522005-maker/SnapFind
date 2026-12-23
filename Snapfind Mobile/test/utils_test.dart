import 'package:flutter_test/flutter_test.dart';

import 'package:snapfind_mobile/src/utils/format.dart';
import 'package:snapfind_mobile/src/utils/highlight.dart';
import 'package:snapfind_mobile/src/utils/search_query.dart';

void main() {
  group('parseSearchQuery', () {
    test('plain words become text terms', () {
      final parsed = parseSearchQuery('receipt total');
      expect(parsed.terms.map((t) => t.text), ['receipt', 'total']);
      expect(parsed.terms.every((t) => !t.isPhrase), isTrue);
      expect(parsed.folder, isNull);
      expect(parsed.isEmpty, isFalse);
    });

    test('quoted phrase stays together', () {
      final parsed = parseSearchQuery('"total due" 499');
      expect(parsed.terms, hasLength(2));
      expect(parsed.terms.first.text, 'total due');
      expect(parsed.terms.first.isPhrase, isTrue);
      expect(parsed.highlightTerms, ['total due', '499']);
    });

    test('in:folder operator sets folder filter', () {
      final parsed = parseSearchQuery('receipt in:Gallery');
      expect(parsed.folder, 'Gallery');
      expect(parsed.terms.map((t) => t.text), ['receipt']);
    });

    test('after:/before: year-month bounds', () {
      final parsed = parseSearchQuery('after:2026-01 before:2026-12');
      expect(parsed.after, DateTime(2026, 1, 1));
      // before:YYYY-MM is exclusive at the start of the next month.
      expect(parsed.before, DateTime(2027, 1, 1));
    });

    test('after:/before: full date bounds', () {
      final parsed = parseSearchQuery('after:2026-03-05 before:2026-03-07');
      expect(parsed.after, DateTime(2026, 3, 5));
      expect(parsed.before, DateTime(2026, 3, 8));
    });

    test('invalid dates degrade to plain text terms', () {
      final parsed = parseSearchQuery('after:2026-13 after:1960');
      expect(parsed.after, isNull);
      expect(parsed.terms.map((t) => t.text), ['after:2026-13', 'after:1960']);
    });

    test('empty and whitespace input is empty', () {
      expect(parseSearchQuery('  ').isEmpty, isTrue);
      expect(parseSearchQuery('').highlightTerms, isEmpty);
    });

    test('unterminated quote still yields a term', () {
      final parsed = parseSearchQuery('"receipt');
      expect(parsed.terms, isNotEmpty);
    });
  });

  group('highlightSegments', () {
    test('marks case-insensitive matches', () {
      final segments = highlightSegments('Total due', ['DUE']);
      expect(segments, [
        const HighlightSegment('Total '),
        const HighlightSegment('due', highlighted: true),
      ]);
    });

    test('longer phrase wins over single words', () {
      final segments = highlightSegments('the bar chart here', [
        'bar',
        'bar chart',
      ]);
      final highlighted = segments.where((s) => s.highlighted).toList();
      expect(highlighted, hasLength(1));
      expect(highlighted.single.text, 'bar chart');
    });

    test('no terms returns one plain segment', () {
      expect(highlightSegments('abc', const []), [
        const HighlightSegment('abc'),
      ]);
      expect(highlightSegments('', const ['x']), isEmpty);
    });
  });

  group('buildSnippet', () {
    test('short text is normalised and returned whole', () {
      expect(buildSnippet('  hello\n  world ', const []), 'hello world');
    });

    test('centres excerpt on first hit', () {
      final text = '${'x ' * 60}needle ${'y ' * 60}';
      final snippet = buildSnippet(text, ['needle'], maxLength: 40);
      expect(snippet, contains('needle'));
      expect(snippet.startsWith('…'), isTrue);
      expect(snippet.endsWith('…'), isTrue);
    });

    test('no hit truncates from the start', () {
      final snippet = buildSnippet('a' * 200, const ['zzz'], maxLength: 10);
      expect(snippet.length, lessThanOrEqualTo(11));
      expect(snippet.endsWith('…'), isTrue);
    });
  });

  group('format', () {
    test('formatBytes units', () {
      expect(formatBytes(0), '0 B');
      expect(formatBytes(512), '512 B');
      expect(formatBytes(1024), '1.0 KB');
      expect(formatBytes(1536), '1.5 KB');
      expect(formatBytes(1024 * 1024), '1.0 MB');
      expect(formatBytes(1024 * 1024 * 1024), '1.00 GB');
    });

    test('formatRelativeTime buckets', () {
      final now = DateTime(2026, 6, 15, 12);
      String ago(Duration d) =>
          formatRelativeTime(now.subtract(d).millisecondsSinceEpoch, now: now);
      expect(ago(const Duration(seconds: 10)), 'just now');
      expect(ago(const Duration(minutes: 5)), '5m ago');
      expect(ago(const Duration(hours: 3)), '3h ago');
      expect(ago(const Duration(days: 2)), '2d ago');
      expect(ago(const Duration(days: 45)), '1mo ago');
      expect(ago(const Duration(days: 400)), '1y ago');
      // Future timestamps read as "just now", never negative.
      expect(
        formatRelativeTime(
          now.add(const Duration(days: 1)).millisecondsSinceEpoch,
          now: now,
        ),
        'just now',
      );
    });
  });
}
