import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/library_provider.dart';
import '../../theme/snap_tokens.dart';
import '../../utils/format.dart';
import '../../widgets/settings_widgets.dart';
import '../../widgets/snap_badge.dart';

/// On-device OCR queue controls, index stats and re-index actions.
class IndexingSettingsScreen extends StatelessWidget {
  const IndexingSettingsScreen({super.key});

  Future<void> _confirmReindex(
    BuildContext context,
    LibraryProvider library,
  ) async {
    final count = library.stats.total;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Re-index all photos?'),
        content: Text(
          'Recognised text for $count photo${count == 1 ? '' : 's'} will be '
          'cleared and read again on this device using the selected OCR '
          'scripts. This can take a while.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Re-index'),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    unawaited(library.rebuildAllOcr());
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Re-indexing started. You can keep using SnapFind.'),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'Indexing',
      contentBuilder: (context, c) {
        final library = context.watch<LibraryProvider>();
        final stats = library.stats;
        final busy = library.isOcrRunning || library.isOcrPaused;

        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Text index',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                            color: c.text,
                          ),
                        ),
                      ),
                      const SnapBadge(label: 'On device'),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Photos are read on this device with Google ML Kit using '
                    'the scripts selected in Language & region.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: _Stat(value: '${stats.total}', label: 'images'),
                      ),
                      Expanded(
                        child: _Stat(
                          value: '${stats.withText}',
                          label: 'with text',
                        ),
                      ),
                      Expanded(
                        child: _Stat(
                          value: formatBytes(stats.totalBytes),
                          label: 'on disk',
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 9,
                    ),
                    decoration: BoxDecoration(
                      color: c.surface2,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      '${stats.searchable} indexed · ${stats.pending} pending · '
                      '${stats.failed} failed',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: c.textSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Text recognition queue',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: c.text,
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (busy) ...[
                    Text(
                      library.isOcrPaused
                          ? 'Paused after ${library.ocrProcessed} of '
                                '${library.ocrTotal} photos.'
                          : library.ocrTotal > 0
                          ? 'Reading text ${library.ocrProcessed} of '
                                '${library.ocrTotal}…'
                          : 'Reading text on this device…',
                      style: TextStyle(
                        fontSize: 13,
                        height: 1.45,
                        color: c.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 10),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(999),
                      child: LinearProgressIndicator(
                        minHeight: 5,
                        value: library.ocrProgress,
                        backgroundColor: c.border,
                        color: c.accent,
                      ),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: library.isOcrPaused
                          ? FilledButton.icon(
                              onPressed: () => unawaited(library.resumeOcr()),
                              icon: const Icon(Icons.play_arrow),
                              label: const Text('Resume OCR'),
                            )
                          : OutlinedButton.icon(
                              onPressed: library.pauseOcr,
                              icon: const Icon(Icons.pause),
                              label: const Text('Pause OCR'),
                            ),
                    ),
                  ] else if (stats.pending > 0) ...[
                    Text(
                      '${stats.pending} '
                      'photo${stats.pending == 1 ? '' : 's'} waiting for text '
                      'recognition.',
                      style: TextStyle(
                        fontSize: 13,
                        height: 1.45,
                        color: c.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: () =>
                            unawaited(library.processPendingOcr(force: true)),
                        icon: const Icon(Icons.play_arrow),
                        label: const Text('Run OCR on pending'),
                      ),
                    ),
                  ] else
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.check_circle_outline,
                          size: 18,
                          color: c.positive,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            stats.total == 0
                                ? 'Import photos from the Library tab to start '
                                      'indexing.'
                                : stats.failed > 0
                                ? 'Queue is clear. Retry the failed photos '
                                      'below.'
                                : 'All photos have been read.',
                            style: TextStyle(
                              fontSize: 13,
                              height: 1.45,
                              color: c.textSecondary,
                            ),
                          ),
                        ),
                      ],
                    ),
                  if (stats.failed > 0) ...[
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: () => unawaited(library.retryFailedOcr()),
                        icon: const Icon(Icons.refresh),
                        label: Text(
                          'Retry ${stats.failed} failed '
                          'photo${stats.failed == 1 ? '' : 's'}',
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  Divider(color: c.border, height: 1),
                  const SizedBox(height: 14),
                  Text(
                    'Re-index everything',
                    style: TextStyle(
                      fontSize: 14.5,
                      fontWeight: FontWeight.w600,
                      color: c.text,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Clears recognised text and runs OCR again for every photo '
                    'using the currently selected scripts.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      onPressed: stats.total == 0
                          ? null
                          : () => _confirmReindex(context, library),
                      icon: const Icon(Icons.restart_alt),
                      label: const Text('Re-index all photos'),
                    ),
                  ),
                ],
              ),
            ),
            if (library.error != null) ...[
              const SizedBox(height: 12),
              SettingsNote(
                text: library.error!,
                icon: Icons.error_outline,
                tone: SettingsNoteTone.danger,
              ),
            ],
            const SizedBox(height: 12),
            const SettingsNote(
              text:
                  'Text recognition runs on this device with Google ML Kit. '
                  'No photo leaves your phone during indexing.',
              icon: Icons.lock_outline,
              tone: SettingsNoteTone.local,
            ),
          ],
        );
      },
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.value, required this.label});

  final String value;
  final String label;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(
            value,
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w700,
              color: c.text,
            ),
          ),
        ),
        const SizedBox(height: 2),
        Text(label, style: TextStyle(fontSize: 11.5, color: c.muted)),
      ],
    );
  }
}
