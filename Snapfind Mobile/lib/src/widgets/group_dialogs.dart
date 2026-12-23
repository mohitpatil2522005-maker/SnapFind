import 'package:flutter/material.dart';

import '../models/image_group.dart';
import '../theme/snap_tokens.dart';

/// Prompts for a new group name. Returns the trimmed non-empty name or null.
Future<String?> showRenameGroupDialog(
  BuildContext context,
  ImageGroup group,
) async {
  final controller = TextEditingController(text: group.name);
  controller.selection = TextSelection(
    baseOffset: 0,
    extentOffset: controller.text.length,
  );
  final name = await showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Rename group'),
      content: TextField(
        controller: controller,
        autofocus: true,
        maxLength: 64,
        textCapitalization: TextCapitalization.sentences,
        decoration: const InputDecoration(labelText: 'Group name'),
        onSubmitted: (value) => Navigator.of(ctx).pop(value),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(),
          child: const Text('Cancel'),
        ),
        ValueListenableBuilder<TextEditingValue>(
          valueListenable: controller,
          builder: (_, value, _) => FilledButton(
            onPressed: value.text.trim().isEmpty
                ? null
                : () => Navigator.of(ctx).pop(value.text),
            child: const Text('Save'),
          ),
        ),
      ],
    ),
  );
  controller.dispose();
  if (name == null) return null;
  final trimmed = name.trim();
  return trimmed.isEmpty ? null : trimmed;
}

/// Confirms deleting a look-alike group (photos are never deleted).
Future<bool> showDeleteGroupDialog(
  BuildContext context,
  ImageGroup group,
) async {
  final c = SnapColors.of(context);
  final confirmed = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Delete group?'),
      content: Text(
        'Remove “${group.name}” from Groups. Your photos stay in the library.',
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
  return confirmed ?? false;
}
