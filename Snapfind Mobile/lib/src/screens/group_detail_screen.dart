import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/image_group.dart';
import '../models/image_record.dart';
import '../state/groups_provider.dart';
import '../theme/snap_tokens.dart';
import '../widgets/group_dialogs.dart';
import '../widgets/image_card.dart';
import 'image_detail_screen.dart';

/// Grid of the photos inside one look-alike group, with rename/delete actions.
class GroupDetailScreen extends StatefulWidget {
  const GroupDetailScreen({super.key, required this.groupId});

  final String groupId;

  @override
  State<GroupDetailScreen> createState() => _GroupDetailScreenState();
}

class _GroupDetailScreenState extends State<GroupDetailScreen> {
  ImageGroup? _find(GroupsProvider groups) {
    for (final group in groups.groups) {
      if (group.id == widget.groupId) return group;
    }
    return null;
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
    Navigator.of(context).pop();
  }

  void _openImage(ImageRecord image) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => ImageDetailScreen(image: image)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    final groups = context.watch<GroupsProvider>();
    final group = _find(groups);

    if (group == null) {
      return Scaffold(
        backgroundColor: c.canvas,
        appBar: AppBar(title: const Text('Group')),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  Icons.auto_awesome_mosaic_outlined,
                  size: 48,
                  color: c.muted,
                ),
                const SizedBox(height: 12),
                Text(
                  'This group no longer exists.',
                  style: TextStyle(fontSize: 15, color: c.textSecondary),
                ),
                const SizedBox(height: 16),
                OutlinedButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('Back to groups'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: c.canvas,
      appBar: AppBar(
        title: Text(group.name, overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(
            tooltip: 'Rename group',
            icon: const Icon(Icons.edit_outlined),
            onPressed: () => _rename(group),
          ),
          IconButton(
            tooltip: 'Delete group',
            icon: const Icon(Icons.delete_outline),
            onPressed: () => _delete(group),
          ),
        ],
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
            child: Text(
              '${group.images.length} '
              'photo${group.images.length == 1 ? '' : 's'} in this group · '
              'grouped on this device',
              style: TextStyle(fontSize: 12.5, color: c.muted),
            ),
          ),
          Expanded(
            child: GridView.builder(
              padding: const EdgeInsets.fromLTRB(16, 2, 16, 24),
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                mainAxisSpacing: 12,
                crossAxisSpacing: 12,
                childAspectRatio: 0.76,
              ),
              itemCount: group.images.length,
              itemBuilder: (context, index) {
                final image = group.images[index];
                return ImageCard(image: image, onTap: () => _openImage(image));
              },
            ),
          ),
        ],
      ),
    );
  }
}
