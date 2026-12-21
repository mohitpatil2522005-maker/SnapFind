import 'dart:io';

import 'package:flutter/material.dart';

import '../models/image_record.dart';
import '../utils/format.dart';

/// Grid card for one library image: thumbnail, file name, OCR status and a
/// short text snippet when recognised text exists.
class ImageCard extends StatelessWidget {
  const ImageCard({super.key, required this.image, required this.onTap});

  final ImageRecord image;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final thumb = File(image.thumbnailPath);
    final hasThumb = image.thumbnailPath.isNotEmpty && thumb.existsSync();
    final theme = Theme.of(context);

    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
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
                      errorBuilder: (_, _, _) => _placeholder(theme),
                    )
                  else
                    _placeholder(theme),
                  Positioned(top: 8, right: 8, child: _statusChip(theme)),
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
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    image.hasText
                        ? image.ocrText!.replaceAll('\n', ' ').trim()
                        : '${formatBytes(image.fileSize)} · '
                              '${formatRelativeTime(image.createdAt)}',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurface.withValues(
                        alpha: 0.65,
                      ),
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

  Widget _placeholder(ThemeData theme) => Container(
    color: theme.colorScheme.surfaceContainerHighest,
    alignment: Alignment.center,
    child: Icon(
      Icons.image_not_supported_outlined,
      size: 36,
      color: theme.colorScheme.onSurface.withValues(alpha: 0.4),
    ),
  );

  Widget _statusChip(ThemeData theme) {
    final (Color bg, String label) = switch (image.ocrStatus) {
      ImageRecord.statusDone => (const Color(0xFF10B981), 'Indexed'),
      ImageRecord.statusFailed => (const Color(0xFFEF4444), 'OCR failed'),
      ImageRecord.statusProcessing => (const Color(0xFFF59E0B), 'Indexing'),
      _ => (const Color(0xFF64748B), 'Pending'),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: const TextStyle(
          color: Colors.white,
          fontSize: 11,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
