import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/library_provider.dart';
import '../../theme/snap_tokens.dart';
import '../../utils/format.dart';
import '../../widgets/settings_widgets.dart';

/// Read-only list of the source folders derived from imports (Gallery, Camera).
class FoldersSettingsScreen extends StatelessWidget {
  const FoldersSettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'Folders',
      contentBuilder: (context, c) {
        final folders = context.watch<LibraryProvider>().folders;
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            Text(
              'Folders come from where you imported each photo — Gallery for '
              'the photo picker, Camera for camera captures. Folder names '
              'work with the in:folder search operator.',
              style: TextStyle(fontSize: 13, height: 1.45, color: c.muted),
            ),
            const SizedBox(height: 16),
            if (folders.isEmpty)
              SettingsCard(
                child: Column(
                  children: [
                    Icon(Icons.folder_open_outlined, size: 36, color: c.muted),
                    const SizedBox(height: 10),
                    Text(
                      'No folders yet',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                        color: c.text,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Import photos from the Library tab and their folders '
                      'will appear here.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 13, color: c.muted),
                    ),
                  ],
                ),
              )
            else ...[
              const SettingsSectionHeader(
                'Import folders',
                padding: EdgeInsets.fromLTRB(4, 0, 4, 8),
              ),
              for (var i = 0; i < folders.length; i++) ...[
                if (i > 0) const SizedBox(height: 10),
                SettingsCard(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 12,
                  ),
                  child: Row(
                    children: [
                      Container(
                        width: 42,
                        height: 42,
                        decoration: BoxDecoration(
                          color: c.surface2,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        alignment: Alignment.center,
                        child: Icon(
                          Icons.folder_outlined,
                          size: 22,
                          color: c.accent,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              folders[i].name.isEmpty
                                  ? 'Unnamed folder'
                                  : folders[i].name,
                              style: TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w600,
                                color: c.text,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '${folders[i].imageCount} '
                              'photo${folders[i].imageCount == 1 ? '' : 's'} · '
                              '${formatBytes(folders[i].totalBytes)}',
                              style: TextStyle(fontSize: 12.5, color: c.muted),
                            ),
                          ],
                        ),
                      ),
                      Text(
                        'in:${folders[i].name}',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontFamily: 'monospace',
                          color: c.muted,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
            const SizedBox(height: 16),
            const SettingsNote(
              text:
                  'Folder watching, custom aliases and subfolder controls are '
                  'not part of the mobile MVP yet. Folders update automatically '
                  'as photos are imported or deleted.',
              icon: Icons.info_outline,
            ),
          ],
        );
      },
    );
  }
}
