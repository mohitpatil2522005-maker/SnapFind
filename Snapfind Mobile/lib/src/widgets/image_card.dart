import 'dart:io';

import 'package:flutter/material.dart';

import '../models/image_record.dart';
import '../theme/snap_tokens.dart';
import '../utils/format.dart';
import '../utils/highlight.dart';

/// Grid card for one library image: thumbnail, file name, OCR status and a
/// short text snippet (with search hits highlighted when [searchTerms] is
/// non-empty).
class ImageCard extends StatelessWidget {
  const ImageCard({
    super.key,
    required this.image,
    required this.onTap,
    this.searchTerms = const [],
  });

  final ImageRecord image;
  final VoidCallback onTap;
  final List<String> searchTerms;

  @override
  Widget build(BuildContext context) {
    final thumb = File(image.thumbnailPath);
    final hasThumb = image.thumbnailPath.isNotEmpty && thumb.existsSync();
    final theme = Theme.of(context);
    final c = SnapColors.of(context);

    final snippet = image.hasText
        ? buildSnippet(image.ocrText!, searchTerms, maxLength: 110)
        : '${formatBytes(image.fileSize)} · '
              '${formatRelativeTime(image.createdAt)}';

    return Material(
      color: c.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: c.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        splashColor: c.accentSoft,
        highlightColor: c.hover,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (hasThumb)
                    Image.file(
                      thumb,
                      fit: BoxFit.cover,
                      errorBuilder: (_, _, _) => _placeholder(c),
                    )
                  else
                    _placeholder(c),
                  Positioned(top: 8, right: 8, child: _statusChip(c)),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 8, 10, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    image.fileName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                      color: c.text,
                    ),
                  ),
                  const SizedBox(height: 3),
                  if (image.hasText && searchTerms.isNotEmpty)
                    Text.rich(
                      TextSpan(
                        children: _snippetSpans(snippet, c),
                      ),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: c.muted,
                        height: 1.35,
                      ),
                    )
                  else
                    Text(
                      snippet,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: c.muted,
                        height: 1.35,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  List<TextSpan> _snippetSpans(String snippet, SnapColors c) {
    return highlightSegments(snippet, searchTerms)
        .map(
          (segment) => TextSpan(
            text: segment.text,
            style: segment.highlighted
                ? TextStyle(
                    color: c.text,
                    fontWeight: FontWeight.w700,
                    backgroundColor: c.accentSoft,
                  )
                : null,
          ),
        )
        .toList();
  }

  Widget _placeholder(SnapColors c) => Container(
    color: c.surface2,
    alignment: Alignment.center,
    child: Icon(
      Icons.image_not_supported_outlined,
      size: 36,
      color: c.muted.withValues(alpha: 0.65),
    ),
  );

  Widget _statusChip(SnapColors c) {
    final (Color bg, Color fg, String label) = switch (image.ocrStatus) {
      ImageRecord.statusDone => (c.badgeLocalBg, c.badgeLocalText, 'Indexed'),
      ImageRecord.statusFailed => (c.danger, c.onDanger, 'OCR failed'),
      ImageRecord.statusProcessing => (
        c.badgeOptionalBg,
        c.badgeOptionalText,
        'Indexing',
      ),
      _ => (c.badgeOptionalBg, c.badgeOptionalText, 'Pending'),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: fg,
          fontSize: 11,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
