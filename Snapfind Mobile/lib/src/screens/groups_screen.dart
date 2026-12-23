import 'dart:io';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/image_group.dart';
import '../models/image_record.dart';
import '../state/groups_provider.dart';
import '../state/library_provider.dart';
import '../theme/snap_tokens.dart';
import '../widgets/group_dialogs.dart';
import 'group_detail_screen.dart';

/// Groups tab: on-device look-alike photo groups computed from 64-bit average
/// hashes. Nothing is uploaded.
class GroupsScreen extends StatefulWidget {
  const GroupsScreen({super.key, this.onOpenLibrary});

  /// Switches the root shell to the Library tab (empty state shortcut).
  final VoidCallback? onOpenLibrary;

  @override
  State<GroupsScreen> createState() => _GroupsScreenState();
}

class _GroupsScreenState extends State<GroupsScreen> {
  bool _refreshRequested = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_refreshRequested) return;
    _refreshRequested = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final groups = context.read<GroupsProvider>();
      if (!groups.loaded) groups.refresh();
    });
  }

  Future<void> _rebuild() async {
    final groups = context.read<GroupsProvider>();
    final count = await groups.rebuild();
    if (!mounted) return;
    final error = groups.error;
    final message =
        error ??
        (count > 0
            ? 'Found $count look-alike group${count == 1 ? '' : 's'}.'
            : 'No look-alike groups found. Try a looser threshold in '
                  'Settings → Visual search.');
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _rename(ImageGroup group) async {
    final groups = context.read<GroupsProvider>();
    final name = await showRenameGroupDialog(context, group);
    if (name == null || !mounted) return;
    await groups.rename(group.id, name);
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text('Renamed group to “$name”')));
  }

  Future<void> _delete(ImageGroup group) async {
    final groups = context.read<GroupsProvider>();
    final confirmed = await showDeleteGroupDialog(context, group);
    if (!confirmed || !mounted) return;
    await groups.delete(group.id);
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text('Deleted “${group.name}”')));
  }

  void _openGroup(ImageGroup group) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => GroupDetailScreen(groupId: group.id),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    final groups = context.watch<GroupsProvider>();
    final library = context.watch<LibraryProvider>();
    final subtitle = groups.hasGroups
        ? '${groups.groups.length} groups · ${groups.totalGroupedImages} photos'
        : 'Look-alike photos on this device';

    return Scaffold(
      backgroundColor: c.canvas,
      appBar: AppBar(
        toolbarHeight: 68,
        titleSpacing: 16,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              'Groups',
              style: TextStyle(
                fontSize: 22,
                fontWeight: FontWeight.w700,
                color: c.text,
              ),
            ),
            const SizedBox(height: 2),
            Text(subtitle, style: TextStyle(fontSize: 12, color: c.muted)),
          ],
        ),
      ),
      body: _buildBody(context, c, groups, library),
    );
  }

  Widget _buildBody(
    BuildContext context,
    SnapColors c,
    GroupsProvider groups,
    LibraryProvider library,
  ) {
    if (groups.error != null && !groups.loaded) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.error_outline, size: 48, color: c.danger),
              const SizedBox(height: 12),
              Text(
                groups.error!,
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 14, color: c.textSecondary),
              ),
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: groups.refresh,
                icon: const Icon(Icons.refresh),
                label: const Text('Try again'),
              ),
            ],
          ),
        ),
      );
    }

    if (!groups.loaded && !groups.isRebuilding) {
      return const Center(child: CircularProgressIndicator());
    }

    if (!groups.hasGroups) {
      return Center(
        child: SingleChildScrollView(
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
                  Icons.auto_awesome_mosaic_outlined,
                  size: 42,
                  color: c.accent,
                ),
              ),
              const SizedBox(height: 20),
              Text(
                'No look-alike groups yet',
                style: TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                  color: c.text,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Group finds photos that look the same — bursts, duplicates or '
                'the same scene — using a visual fingerprint computed on this '
                'device. Nothing is uploaded.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 14, height: 1.45, color: c.muted),
              ),
              const SizedBox(height: 22),
              if (groups.isRebuilding) ...[
                const SizedBox(
                  width: 200,
                  child: LinearProgressIndicator(minHeight: 4),
                ),
                const SizedBox(height: 10),
                Text(
                  'Comparing photos on this device…',
                  style: TextStyle(fontSize: 12.5, color: c.muted),
                ),
              ] else if (!library.hasImages) ...[
                if (widget.onOpenLibrary != null)
                  FilledButton.icon(
                    onPressed: widget.onOpenLibrary,
                    icon: const Icon(Icons.photo_library_outlined),
                    label: const Text('Open Library'),
                  ),
                const SizedBox(height: 10),
                Text(
                  'Import photos first, then come back to group them.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12.5, color: c.muted),
                ),
              ] else
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: _rebuild,
                    icon: const Icon(Icons.auto_awesome_mosaic_outlined),
                    label: const Text('Find look-alike groups'),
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
                      'Grouping runs fully on this device.',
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

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 6, 8, 4),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  'Grouped by visual similarity on this device',
                  style: TextStyle(fontSize: 12, color: c.muted),
                ),
              ),
              TextButton.icon(
                onPressed: groups.isRebuilding ? null : _rebuild,
                icon: groups.isRebuilding
                    ? SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: c.accent,
                        ),
                      )
                    : const Icon(Icons.refresh, size: 18),
                label: const Text('Re-group'),
              ),
            ],
          ),
        ),
        if (groups.isRebuilding)
          LinearProgressIndicator(
            minHeight: 2,
            color: c.accent,
            backgroundColor: Colors.transparent,
          ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: groups.refresh,
            child: ListView.separated(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
              itemCount: groups.groups.length,
              separatorBuilder: (_, _) => const SizedBox(height: 12),
              itemBuilder: (context, index) {
                final group = groups.groups[index];
                return _GroupCard(
                  group: group,
                  onTap: () => _openGroup(group),
                  onRename: () => _rename(group),
                  onDelete: () => _delete(group),
                );
              },
            ),
          ),
        ),
      ],
    );
  }
}

class _GroupCard extends StatelessWidget {
  const _GroupCard({
    required this.group,
    required this.onTap,
    required this.onRename,
    required this.onDelete,
  });

  final ImageGroup group;
  final VoidCallback onTap;
  final VoidCallback onRename;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    final radius = BorderRadius.circular(12);
    final preview = group.images.take(4).toList();

    return Material(
      color: c.card,
      shape: RoundedRectangleBorder(
        borderRadius: radius,
        side: BorderSide(color: c.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        splashColor: c.accentSoft,
        highlightColor: c.hover,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              height: 116,
              child: Row(
                children: [
                  for (var i = 0; i < preview.length; i++) ...[
                    if (i > 0) const SizedBox(width: 2),
                    Expanded(child: _PreviewTile(image: preview[i])),
                  ],
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 10, 4, 10),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          group.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                            color: c.text,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${group.images.length} '
                          'photo${group.images.length == 1 ? '' : 's'}',
                          style: TextStyle(fontSize: 12.5, color: c.muted),
                        ),
                      ],
                    ),
                  ),
                  PopupMenuButton<String>(
                    tooltip: 'Group actions',
                    icon: Icon(Icons.more_vert, color: c.muted),
                    color: c.card,
                    onSelected: (value) {
                      if (value == 'rename') onRename();
                      if (value == 'delete') onDelete();
                    },
                    itemBuilder: (_) => [
                      PopupMenuItem(
                        value: 'rename',
                        child: Row(
                          children: [
                            Icon(
                              Icons.edit_outlined,
                              size: 18,
                              color: c.textSecondary,
                            ),
                            const SizedBox(width: 10),
                            const Text('Rename'),
                          ],
                        ),
                      ),
                      PopupMenuItem(
                        value: 'delete',
                        child: Row(
                          children: [
                            Icon(
                              Icons.delete_outline,
                              size: 18,
                              color: c.danger,
                            ),
                            const SizedBox(width: 10),
                            Text('Delete', style: TextStyle(color: c.danger)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PreviewTile extends StatelessWidget {
  const _PreviewTile({required this.image});

  final ImageRecord image;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    final file = File(
      image.thumbnailPath.isNotEmpty ? image.thumbnailPath : image.filePath,
    );
    final exists = file.path.isNotEmpty && file.existsSync();
    if (!exists) {
      return Container(
        color: c.surface2,
        alignment: Alignment.center,
        child: Icon(
          Icons.image_not_supported_outlined,
          size: 24,
          color: c.muted,
        ),
      );
    }
    return Image.file(
      file,
      fit: BoxFit.cover,
      width: double.infinity,
      height: double.infinity,
      errorBuilder: (_, _, _) => Container(
        color: c.surface2,
        alignment: Alignment.center,
        child: Icon(
          Icons.image_not_supported_outlined,
          size: 24,
          color: c.muted,
        ),
      ),
    );
  }
}
