import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/image_record.dart';
import '../models/tag.dart';
import '../state/app_state.dart';
import '../utils/format.dart';
import '../utils/highlight.dart';
import '../utils/search_query.dart';

class ImageDetailScreen extends StatefulWidget {
  const ImageDetailScreen({super.key, this.image});

  /// Direct image (preferred). Falls back to route arguments for
  /// `Navigator.pushNamed('/image_detail', arguments: image)`.
  final ImageRecord? image;

  @override
  State<ImageDetailScreen> createState() => _ImageDetailScreenState();
}

class _ImageDetailScreenState extends State<ImageDetailScreen> {
  late Future<List<TagRecord>> _tagsFuture;
  bool _tagsRequested = false;

  @override
  void initState() {
    super.initState();
    _tagsFuture = Future.value(const <TagRecord>[]);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final image = widget.image;
      if (image != null) _loadTags(image);
    });
  }

  ImageRecord? _resolveImage(BuildContext context) {
    if (widget.image != null) return widget.image;
    final args = ModalRoute.of(context)?.settings.arguments;
    return args is ImageRecord ? args : null;
  }

  Future<void> _loadTags(ImageRecord image) async {
    _tagsFuture = context.read<AppState>().db.listTagsForImage(image.id);
  }

  Future<void> _copyText(String text) async {
    await Clipboard.setData(ClipboardData(text: text));
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(const SnackBar(content: Text('Copied to clipboard')));
  }

  Future<void> _confirmDelete(ImageRecord image) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete image'),
        content: const Text(
          'Remove this photo from SnapFind? The copy stored in the app '
          'will be deleted. Your original gallery photo is not touched.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: TextButton.styleFrom(foregroundColor: Colors.red),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    await context.read<AppState>().deleteImage(image.id);
    if (!mounted) return;
    Navigator.of(context).pop();
  }

  Future<void> _addTag(ImageRecord image) async {
    final controller = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add tag'),
        content: TextField(
          controller: controller,
          autofocus: true,
          maxLength: 64,
          decoration: const InputDecoration(hintText: 'e.g. receipt, exam'),
          onSubmitted: (v) => Navigator.of(ctx).pop(v),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text),
            child: const Text('Add'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (name == null || name.trim().isEmpty || !mounted) return;
    final db = context.read<AppState>().db;
    await db.addTagToImage(image.id, name);
    if (!mounted) return;
    setState(() => _tagsFuture = db.listTagsForImage(image.id));
  }

  @override
  Widget build(BuildContext context) {
    final image = _resolveImage(context);
    if (image == null) {
      return const Scaffold(body: Center(child: Text('Image not found')));
    }
    // Load tags once per build of a fresh detail screen.
    if (!_tagsRequested) {
      _tagsRequested = true;
      _loadTags(image);
    }

    final theme = Theme.of(context);
    final file = File(image.filePath);
    final hasFile = image.filePath.isNotEmpty && file.existsSync();
    final query = context.watch<AppState>().searchQuery;
    final terms = parseSearchQuery(query).highlightTerms;
    final segments = highlightSegments(image.ocrText ?? '', terms);
    const baseStyle = TextStyle(fontSize: 15, height: 1.5);
    final ocrSpans = segments
        .map(
          (s) => TextSpan(
            text: s.text,
            style: s.highlighted
                ? baseStyle.copyWith(
                    backgroundColor: const Color(0xFFFFE58A),
                    fontWeight: FontWeight.w600,
                  )
                : baseStyle,
          ),
        )
        .toList();

    return Scaffold(
      appBar: AppBar(
        title: Text(image.fileName, overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(
            icon: const Icon(Icons.delete_outline),
            tooltip: 'Delete',
            onPressed: () => _confirmDelete(image),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: AspectRatio(
                aspectRatio: 4 / 3,
                child: Container(
                  width: double.infinity,
                  color: theme.colorScheme.surfaceContainerHighest,
                  alignment: Alignment.center,
                  child: hasFile
                      ? Image.file(
                          file,
                          fit: BoxFit.cover,
                          width: double.infinity,
                          height: double.infinity,
                          errorBuilder: (_, _, _) => const Icon(
                            Icons.image_not_supported,
                            size: 60,
                            color: Color(0xFF94A3B8),
                          ),
                        )
                      : const Icon(
                          Icons.image_not_supported,
                          size: 60,
                          color: Color(0xFF94A3B8),
                        ),
                ),
              ),
            ),
            const SizedBox(height: 24),
            Text(
              'Details',
              style: theme.textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 12),
            _infoRow(theme, 'File name', image.fileName),
            _infoRow(theme, 'Folder', image.folderName),
            _infoRow(theme, 'Size', formatBytes(image.fileSize)),
            if (image.width != null && image.height != null)
              _infoRow(theme, 'Dimensions', '${image.width} × ${image.height}'),
            _infoRow(theme, 'Added', formatDateTime(image.createdAt)),
            if (image.indexedAt != null)
              _infoRow(theme, 'Indexed', formatDateTime(image.indexedAt!)),
            _infoRow(theme, 'Status', _statusLabel(image.ocrStatus)),
            if (image.ocrError != null)
              _infoRow(theme, 'OCR error', image.ocrError!),
            const SizedBox(height: 24),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Recognised text',
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (image.hasText)
                  TextButton.icon(
                    onPressed: () => _copyText(image.ocrText!),
                    icon: const Icon(Icons.copy, size: 18),
                    label: const Text('Copy'),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: theme.colorScheme.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: theme.dividerColor),
              ),
              child: image.hasText
                  ? Text.rich(TextSpan(children: ocrSpans))
                  : Text(
                      image.ocrStatus == ImageRecord.statusFailed
                          ? 'Text recognition failed for this photo.'
                          : 'No text recognised yet. Import the photo again '
                                'or check that OCR is enabled in Settings.',
                      style: const TextStyle(
                        fontStyle: FontStyle.italic,
                        color: Color(0xFF64748B),
                      ),
                    ),
            ),
            const SizedBox(height: 24),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Tags',
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                TextButton.icon(
                  onPressed: () => _addTag(image),
                  icon: const Icon(Icons.add, size: 18),
                  label: const Text('Add'),
                ),
              ],
            ),
            const SizedBox(height: 8),
            FutureBuilder<List<TagRecord>>(
              future: _tagsFuture,
              builder: (context, snapshot) {
                final tags = snapshot.data ?? const <TagRecord>[];
                if (tags.isEmpty) {
                  return const Text(
                    'No tags yet.',
                    style: TextStyle(color: Color(0xFF94A3B8)),
                  );
                }
                return Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: tags
                      .map(
                        (tag) => Chip(
                          label: Text(tag.name),
                          deleteIcon: const Icon(Icons.close, size: 18),
                          onDeleted: () async {
                            final db = context.read<AppState>().db;
                            await db.removeTagFromImage(image.id, tag.id);
                            if (!mounted) return;
                            setState(
                              () => _tagsFuture = db.listTagsForImage(image.id),
                            );
                          },
                        ),
                      )
                      .toList(),
                );
              },
            ),
            const SizedBox(height: 32),
          ],
        ),
      ),
    );
  }

  String _statusLabel(String status) => switch (status) {
    ImageRecord.statusDone => 'Indexed',
    ImageRecord.statusFailed => 'OCR failed',
    ImageRecord.statusProcessing => 'Indexing…',
    _ => 'Pending',
  };

  Widget _infoRow(ThemeData theme, String label, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 110,
            child: Text(
              label,
              style: const TextStyle(fontSize: 14, color: Color(0xFF64748B)),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: theme.textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
