import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/image_record.dart';
import '../models/tag.dart';
import '../state/library_provider.dart';
import '../state/search_provider.dart';
import '../theme/snap_tokens.dart';
import '../utils/format.dart';
import '../utils/highlight.dart';
import '../widgets/settings_widgets.dart';

/// Full-screen photo detail: preview, metadata, on-device OCR text, tags and
/// delete. Uses the library (midnight-navy) palette.
class ImageDetailScreen extends StatefulWidget {
  const ImageDetailScreen({super.key, this.image, this.highlightTerms});

  /// Direct image (preferred). Falls back to route arguments for callers that
  /// still push this screen with `arguments: image`.
  final ImageRecord? image;

  /// Terms highlighted in the recognised text. When omitted, the active
  /// search query's terms are used.
  final List<String>? highlightTerms;

  @override
  State<ImageDetailScreen> createState() => _ImageDetailScreenState();
}

class _ImageDetailScreenState extends State<ImageDetailScreen> {
  Future<List<TagRecord>> _tagsFuture = Future.value(const <TagRecord>[]);
  bool _tagsRequested = false;

  ImageRecord? _resolveImage(BuildContext context) {
    if (widget.image != null) return widget.image;
    final args = ModalRoute.of(context)?.settings.arguments;
    return args is ImageRecord ? args : null;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_tagsRequested) return;
    _tagsRequested = true;
    final image = _resolveImage(context);
    if (image != null) {
      _tagsFuture = context.read<LibraryProvider>().listTags(image.id);
    }
  }

  ImageRecord _latest(LibraryProvider library, ImageRecord fallback) {
    for (final image in library.images) {
      if (image.id == fallback.id) return image;
    }
    return fallback;
  }

  Future<void> _copyText(String text) async {
    await Clipboard.setData(ClipboardData(text: text));
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(const SnackBar(content: Text('Copied to clipboard')));
  }

  Future<void> _confirmDelete(ImageRecord image) async {
    final library = context.read<LibraryProvider>();
    final c = SnapColors.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete photo'),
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
            style: TextButton.styleFrom(foregroundColor: c.danger),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    final ok = await library.deleteImage(image);
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).pop();
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(library.error ?? 'Could not delete the photo.')),
      );
    }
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
    final library = context.read<LibraryProvider>();
    try {
      final tags = await library.addTag(image.id, name);
      if (!mounted) return;
      setState(() => _tagsFuture = Future.value(tags));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('Could not add tag: $e')));
    }
  }

  Future<void> _removeTag(ImageRecord image, TagRecord tag) async {
    final library = context.read<LibraryProvider>();
    try {
      final tags = await library.removeTag(image.id, tag.id);
      if (!mounted) return;
      setState(() => _tagsFuture = Future.value(tags));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('Could not remove tag: $e')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final fallback = _resolveImage(context);
    if (fallback == null) {
      return const Scaffold(body: Center(child: Text('Image not found')));
    }
    final library = context.watch<LibraryProvider>();
    final image = _latest(library, fallback);
    final c = SnapColors.of(context);
    final file = File(image.filePath);
    final hasFile = image.filePath.isNotEmpty && file.existsSync();
    final terms =
        widget.highlightTerms ?? context.watch<SearchProvider>().highlightTerms;

    return Scaffold(
      backgroundColor: c.canvas,
      appBar: AppBar(
        backgroundColor: c.canvas,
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
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: Container(
                width: double.infinity,
                height: 260,
                color: c.surface2,
                alignment: Alignment.center,
                child: hasFile
                    ? Image.file(
                        file,
                        fit: BoxFit.contain,
                        width: double.infinity,
                        height: double.infinity,
                        errorBuilder: (_, _, _) => Icon(
                          Icons.image_not_supported_outlined,
                          size: 56,
                          color: c.muted,
                        ),
                      )
                    : Icon(
                        Icons.image_not_supported_outlined,
                        size: 56,
                        color: c.muted,
                      ),
              ),
            ),
            const SizedBox(height: 20),
            Text(
              'Details',
              style: TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w700,
                color: c.text,
              ),
            ),
            const SizedBox(height: 10),
            SettingsCard(
              child: Column(
                children: [
                  _infoRow(c, 'File name', image.fileName),
                  _infoRow(c, 'Folder', image.folderName),
                  _infoRow(c, 'Size', formatBytes(image.fileSize)),
                  if (image.width != null && image.height != null)
                    _infoRow(
                      c,
                      'Dimensions',
                      '${image.width} × ${image.height}',
                    ),
                  _infoRow(c, 'Added', formatDateTime(image.createdAt)),
                  if (image.indexedAt != null)
                    _infoRow(c, 'Indexed', formatDateTime(image.indexedAt!)),
                  _infoRow(
                    c,
                    'Status',
                    _statusLabel(image.ocrStatus),
                    last: true,
                  ),
                  if (image.ocrError != null && !image.hasText)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        image.ocrError!,
                        style: TextStyle(fontSize: 12, color: c.danger),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 20),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Recognised text',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: c.text,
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
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: c.card,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: c.border),
              ),
              child: _buildOcrContent(context, library, image, terms, c),
            ),
            const SizedBox(height: 20),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Tags',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: c.text,
                  ),
                ),
                TextButton.icon(
                  onPressed: () => _addTag(image),
                  icon: const Icon(Icons.add, size: 18),
                  label: const Text('Add'),
                ),
              ],
            ),
            const SizedBox(height: 4),
            FutureBuilder<List<TagRecord>>(
              future: _tagsFuture,
              builder: (context, snapshot) {
                final tags = snapshot.data ?? const <TagRecord>[];
                if (tags.isEmpty) {
                  return Text(
                    'No tags yet. Add your own labels for quick recall.',
                    style: TextStyle(fontSize: 13, color: c.muted),
                  );
                }
                return Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: tags
                      .map(
                        (tag) => InputChip(
                          label: Text(
                            tag.name,
                            style: TextStyle(color: c.text),
                          ),
                          backgroundColor: c.surface2,
                          side: BorderSide(color: c.border),
                          deleteIcon: Icon(
                            Icons.close,
                            size: 18,
                            color: c.muted,
                          ),
                          deleteButtonTooltipMessage: 'Remove ${tag.name}',
                          onDeleted: () => _removeTag(image, tag),
                        ),
                      )
                      .toList(),
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildOcrContent(
    BuildContext context,
    LibraryProvider library,
    ImageRecord image,
    List<String> terms,
    SnapColors c,
  ) {
    if (image.hasText) {
      final segments = highlightSegments(image.ocrText ?? '', terms);
      const baseStyle = TextStyle(
        fontSize: 14.5,
        height: 1.55,
        fontFamily: 'monospace',
        fontFamilyFallback: ['NotoSansDevanagari'],
      );
      return SelectableText.rich(
        TextSpan(
          style: baseStyle.copyWith(color: c.text),
          children: segments
              .map(
                (segment) => TextSpan(
                  text: segment.text,
                  style: segment.highlighted
                      ? baseStyle.copyWith(
                          backgroundColor: c.accentSoft,
                          color: c.text,
                          fontWeight: FontWeight.w700,
                        )
                      : null,
                ),
              )
              .toList(),
        ),
      );
    }

    // Still pending: a loop may be running elsewhere in the app.
    final pending =
        image.ocrStatus == ImageRecord.statusPending ||
        image.ocrStatus == ImageRecord.statusProcessing;
    if (pending) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (library.isOcrRunning)
                SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: c.accent,
                  ),
                )
              else
                Icon(Icons.schedule, size: 18, color: c.muted),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  library.isOcrRunning
                      ? 'Reading text on this device…'
                      : 'Text recognition is pending for this photo.',
                  style: TextStyle(fontSize: 13.5, color: c.muted),
                ),
              ),
            ],
          ),
          if (!library.isOcrRunning)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: OutlinedButton.icon(
                onPressed: () => library.retryOcrFor(image.id),
                icon: const Icon(Icons.document_scanner_outlined, size: 18),
                label: const Text('Read text'),
              ),
            ),
        ],
      );
    }

    if (image.ocrStatus == ImageRecord.statusFailed) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.error_outline, size: 18, color: c.danger),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  image.ocrError ?? 'Text recognition failed for this photo.',
                  style: TextStyle(
                    fontSize: 13.5,
                    color: c.muted,
                    height: 1.45,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: () => library.retryOcrFor(image.id),
            icon: const Icon(Icons.refresh, size: 18),
            label: const Text('Retry OCR'),
          ),
        ],
      );
    }

    return Text(
      'No text was found in this photo.',
      style: TextStyle(
        fontSize: 13.5,
        fontStyle: FontStyle.italic,
        color: c.muted,
      ),
    );
  }

  String _statusLabel(String status) => switch (status) {
    ImageRecord.statusDone => 'Indexed',
    ImageRecord.statusFailed => 'OCR failed',
    ImageRecord.statusProcessing => 'Indexing…',
    _ => 'Pending',
  };

  Widget _infoRow(
    SnapColors c,
    String label,
    String value, {
    bool last = false,
  }) {
    return Padding(
      padding: EdgeInsets.only(bottom: last ? 0 : 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 104,
            child: Text(label, style: TextStyle(fontSize: 13, color: c.muted)),
          ),
          Expanded(
            child: Text(
              value,
              style: TextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w500,
                color: c.text,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
