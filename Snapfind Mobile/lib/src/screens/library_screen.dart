import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/image_record.dart';
import '../state/library_provider.dart';
import '../theme/snap_tokens.dart';
import '../widgets/image_card.dart';
import 'image_detail_screen.dart';

/// Library tab: imported photos, OCR queue status and import entry points.
class LibraryScreen extends StatefulWidget {
  const LibraryScreen({super.key});

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  Future<void> _runImport(Future<String?> Function() action) async {
    final library = context.read<LibraryProvider>();
    final summary = await action();
    if (!mounted) return;
    final error = library.error;
    if (summary == null && error == null) return;
    final message = summary == null
        ? error!
        : (error != null && !summary.contains(error))
        ? '$summary\n$error'
        : summary;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
    if (library.error != null) library.clearError();
  }

  void _showImportSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (sheetContext) {
        final c = SnapColors.of(sheetContext);
        return SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
                  child: Text(
                    'Add photos',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: c.text,
                    ),
                  ),
                ),
                ListTile(
                  minTileHeight: 56,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 20),
                  leading: Icon(Icons.photo_library_outlined, color: c.accent),
                  title: const Text('Import from gallery'),
                  subtitle: const Text('Pick one or more photos'),
                  onTap: () {
                    Navigator.of(sheetContext).pop();
                    _runImport(
                      context.read<LibraryProvider>().importFromGallery,
                    );
                  },
                ),
                ListTile(
                  minTileHeight: 56,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 20),
                  leading: Icon(Icons.photo_camera_outlined, color: c.accent),
                  title: const Text('Take a photo'),
                  subtitle: const Text('Capture a document or screenshot'),
                  onTap: () {
                    Navigator.of(sheetContext).pop();
                    _runImport(context.read<LibraryProvider>().capturePhoto);
                  },
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 4),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(Icons.lock_outline, size: 16, color: c.muted),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Photos are copied into SnapFind’s private storage. '
                          'Your originals stay in the gallery.',
                          style: TextStyle(
                            fontSize: 12,
                            height: 1.45,
                            color: c.muted,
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
      },
    );
  }

  void _openImage(ImageRecord image) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => ImageDetailScreen(image: image)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Scaffold(
      backgroundColor: c.canvas,
      appBar: AppBar(
        toolbarHeight: 68,
        titleSpacing: 16,
        title: Consumer<LibraryProvider>(
          builder: (context, library, _) => Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Library',
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w700,
                  color: c.text,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                '${library.stats.total} images · '
                '${library.stats.searchable} searchable',
                style: TextStyle(fontSize: 12, color: c.muted),
              ),
            ],
          ),
        ),
        actions: [
          Consumer<LibraryProvider>(
            builder: (context, library, _) => IconButton(
              tooltip: 'Take a photo',
              icon: const Icon(Icons.photo_camera_outlined),
              onPressed: library.isImporting
                  ? null
                  : () => _runImport(library.capturePhoto),
            ),
          ),
          Consumer<LibraryProvider>(
            builder: (context, library, _) => IconButton(
              tooltip: 'Import photos',
              icon: const Icon(Icons.add_photo_alternate_outlined),
              onPressed: library.isImporting ? null : _showImportSheet,
            ),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: Consumer<LibraryProvider>(
        builder: (context, library, _) {
          final hasImages = library.hasImages;
          if (library.isInitializing && !hasImages) {
            return Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const CircularProgressIndicator(),
                  const SizedBox(height: 16),
                  Text(
                    'Opening your on-device library…',
                    style: TextStyle(color: c.muted, fontSize: 13),
                  ),
                ],
              ),
            );
          }
          if (library.error != null && !hasImages && !library.isInitializing) {
            return _CenteredScroll(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.error_outline, size: 56, color: c.danger),
                    const SizedBox(height: 16),
                    Text(
                      'Could not open the library',
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w700,
                        color: c.text,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      library.error!,
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 13, color: c.muted),
                    ),
                    const SizedBox(height: 20),
                    FilledButton.icon(
                      onPressed: () {
                        library.clearError();
                        if (library.initialized) {
                          library.refresh();
                        } else {
                          library.initialize();
                        }
                      },
                      icon: const Icon(Icons.refresh),
                      label: const Text('Try again'),
                    ),
                  ],
                ),
              ),
            );
          }
          if (!hasImages) {
            return _CenteredScroll(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 88,
                      height: 88,
                      decoration: BoxDecoration(
                        color: c.surface2,
                        borderRadius: BorderRadius.circular(24),
                        border: Border.all(color: c.border),
                      ),
                      child: Icon(
                        Icons.document_scanner_outlined,
                        size: 42,
                        color: c.accent,
                      ),
                    ),
                    const SizedBox(height: 20),
                    Text(
                      'No photos yet',
                      style: TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w700,
                        color: c.text,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Import photos or take a picture. SnapFind reads the '
                      'text inside them on this device so you can search it '
                      'later.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 14,
                        height: 1.45,
                        color: c.muted,
                      ),
                    ),
                    const SizedBox(height: 24),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: library.isImporting
                            ? null
                            : _showImportSheet,
                        icon: const Icon(Icons.add_photo_alternate_outlined),
                        label: const Text('Import photos'),
                      ),
                    ),
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: library.isImporting
                            ? null
                            : () => _runImport(library.capturePhoto),
                        icon: const Icon(Icons.photo_camera_outlined),
                        label: const Text('Take a photo'),
                      ),
                    ),
                    const SizedBox(height: 16),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.lock_outline, size: 15, color: c.muted),
                        const SizedBox(width: 6),
                        Flexible(
                          child: Text(
                            'Your photos stay on this device.',
                            style: TextStyle(fontSize: 12, color: c.muted),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          }

          return RefreshIndicator(
            color: c.accent,
            backgroundColor: c.card,
            onRefresh: library.refresh,
            child: CustomScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              slivers: [
                if (library.isImporting)
                  SliverToBoxAdapter(
                    child: _ProgressBanner(
                      icon: Icons.downloading_outlined,
                      label: library.importTotal > 0
                          ? 'Importing ${library.importProcessed} of '
                                '${library.importTotal}…'
                          : 'Importing photos…',
                      value: library.importProgress,
                    ),
                  ),
                if (library.isOcrRunning || library.isOcrPaused)
                  SliverToBoxAdapter(
                    child: _ProgressBanner(
                      icon: Icons.document_scanner_outlined,
                      label: library.isOcrPaused
                          ? 'Text recognition paused'
                          : library.ocrTotal > 0
                          ? 'Reading text ${library.ocrProcessed} of '
                                '${library.ocrTotal}…'
                          : 'Reading text on this device…',
                      value: library.ocrProgress,
                      actionLabel: library.isOcrPaused ? 'Resume' : 'Pause',
                      onAction: library.isOcrPaused
                          ? library.resumeOcr
                          : library.pauseOcr,
                    ),
                  ),
                if (library.error != null)
                  SliverToBoxAdapter(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                      child: _InlineError(
                        message: library.error!,
                        onDismiss: library.clearError,
                      ),
                    ),
                  ),
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 96),
                  sliver: SliverGrid(
                    gridDelegate:
                        const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 2,
                          mainAxisSpacing: 12,
                          crossAxisSpacing: 12,
                          childAspectRatio: 0.76,
                        ),
                    delegate: SliverChildBuilderDelegate((context, index) {
                      final image = library.images[index];
                      return ImageCard(
                        image: image,
                        onTap: () => _openImage(image),
                      );
                    }, childCount: library.images.length),
                  ),
                ),
              ],
            ),
          );
        },
      ),
      floatingActionButton: Consumer<LibraryProvider>(
        builder: (context, library, _) => library.hasImages
            ? FloatingActionButton(
                backgroundColor: c.accent,
                foregroundColor: c.onAccent,
                tooltip: 'Import photos',
                onPressed: library.isImporting ? null : _showImportSheet,
                child: library.isImporting
                    ? SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.2,
                          color: c.onAccent,
                        ),
                      )
                    : const Icon(Icons.add_photo_alternate_outlined),
              )
            : const SizedBox.shrink(),
      ),
    );
  }
}

class _CenteredScroll extends StatelessWidget {
  const _CenteredScroll({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final library = context.read<LibraryProvider>();
    return LayoutBuilder(
      builder: (context, constraints) => RefreshIndicator(
        onRefresh: library.refresh,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: constraints.maxHeight),
            child: Center(child: child),
          ),
        ),
      ),
    );
  }
}

class _ProgressBanner extends StatelessWidget {
  const _ProgressBanner({
    required this.icon,
    required this.label,
    required this.value,
    this.actionLabel,
    this.onAction,
  });

  final IconData icon;
  final String label;
  final double? value;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
      child: Container(
        padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
        decoration: BoxDecoration(
          color: c.card,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: c.border),
        ),
        child: Row(
          children: [
            Icon(icon, size: 18, color: c.accent),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    label,
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: c.text,
                    ),
                  ),
                  const SizedBox(height: 6),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(999),
                    child: LinearProgressIndicator(
                      minHeight: 4,
                      value: value,
                      backgroundColor: c.border,
                      color: c.accent,
                    ),
                  ),
                ],
              ),
            ),
            if (actionLabel != null && onAction != null)
              TextButton(
                onPressed: onAction,
                style: TextButton.styleFrom(
                  minimumSize: const Size(44, 44),
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                ),
                child: Text(actionLabel!),
              ),
          ],
        ),
      ),
    );
  }
}

class _InlineError extends StatelessWidget {
  const _InlineError({required this.message, required this.onDismiss});

  final String message;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
      decoration: BoxDecoration(
        color: c.danger.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: c.danger.withValues(alpha: 0.35)),
      ),
      child: Row(
        children: [
          Icon(Icons.error_outline, size: 18, color: c.danger),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: TextStyle(fontSize: 12.5, color: c.danger),
            ),
          ),
          IconButton(
            tooltip: 'Dismiss',
            icon: Icon(Icons.close, size: 18, color: c.danger),
            onPressed: onDismiss,
          ),
        ],
      ),
    );
  }
}
