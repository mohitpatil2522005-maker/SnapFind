import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../config/app_config.dart';
import '../../state/library_provider.dart';
import '../../state/settings_provider.dart';
import '../../theme/snap_tokens.dart';
import '../../utils/format.dart';
import '../../widgets/settings_widgets.dart';
import '../../widgets/snap_badge.dart';

/// Advanced options: optional/planned cloud features, resetting preferences
/// and erasing the local library. Only real actions are interactive.
class AdvancedSettingsScreen extends StatelessWidget {
  const AdvancedSettingsScreen({super.key});

  Future<void> _resetSettings(BuildContext context) async {
    final settings = context.read<SettingsProvider>();
    final c = SnapColors.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Reset all settings?'),
        content: const Text(
          'Appearance, automatic OCR, OCR scripts and the look-alike '
          'threshold go back to their defaults. Your photos, recognised '
          'text, tags and saved searches are not touched.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: TextButton.styleFrom(foregroundColor: c.danger),
            child: const Text('Reset'),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    await settings.resetDefaults();
    if (!context.mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(const SnackBar(content: Text('Settings reset to defaults')));
  }

  Future<void> _eraseLibrary(BuildContext context) async {
    final library = context.read<LibraryProvider>();
    final c = SnapColors.of(context);
    final count = library.stats.total;
    if (count == 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('The library is already empty.')),
      );
      return;
    }
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Erase library?'),
        content: Text(
          'This permanently removes $count '
          'photo${count == 1 ? '' : 's'} from SnapFind, including recognised '
          'text, tags, look-alike groups and saved searches. Your original '
          'photos in the device gallery are not touched.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: TextButton.styleFrom(foregroundColor: c.danger),
            child: const Text('Erase library'),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    final ok = await library.eraseLibrary();
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          ok
              ? 'Library erased from this device'
              : (library.error ?? 'Could not erase the library.'),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'Advanced',
      contentBuilder: (context, c) {
        final library = context.watch<LibraryProvider>();
        final apiConfigured = AppConfig.apiConfigured;
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            const SettingsSectionHeader(
              'Optional cloud features',
              padding: EdgeInsets.fromLTRB(4, 0, 4, 8),
            ),
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Cloud services',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                            color: c.text,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      const SnapBadge(
                        label: 'Optional',
                        kind: SnapBadgeKind.optional,
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'SnapFind Mobile works fully on-device. Jina AI ranking, '
                    'cloud OCR, gallery sharing and device sync are not part '
                    'of the mobile MVP yet; there is no API-key field or '
                    'fake switch here.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 12),
                  _ServiceStatusRow(
                    label: 'Supabase account (optional sign-in)',
                    value: AppConfig.supabaseConfigured
                        ? 'Configured in this build'
                        : 'Not configured · local-only',
                    active: AppConfig.supabaseConfigured,
                  ),
                  const SizedBox(height: 8),
                  _ServiceStatusRow(
                    label: 'SnapFind REST backend',
                    value: apiConfigured
                        ? 'URL set, not wired to any screen'
                        : 'Not configured · unused',
                    active: false,
                  ),
                  const SizedBox(height: 8),
                  const _ServiceStatusRow(
                    label: 'Jina ranking · Cloud OCR · Gallery sharing · Sync',
                    value: 'Planned',
                    active: false,
                  ),
                ],
              ),
            ),
            const SettingsSectionHeader('Preferences'),
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Reset all settings',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: c.text,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Restores default appearance (Dark), automatic OCR, OCR '
                    'scripts (Latin) and the look-alike threshold (84%). Your '
                    'photos and data are not touched.',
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
                      onPressed: () => _resetSettings(context),
                      icon: const Icon(Icons.restart_alt),
                      label: const Text('Reset all settings'),
                    ),
                  ),
                ],
              ),
            ),
            const SettingsSectionHeader('Danger zone'),
            SettingsCard(
              borderColor: c.danger.withValues(alpha: 0.4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Erase library',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: c.danger,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Deletes all imported copies, thumbnails, recognised text, '
                    'tags, saved searches and look-alike groups stored by '
                    'SnapFind. The library currently holds '
                    '${library.stats.total} photo${library.stats.total == 1 ? '' : 's'} '
                    '(${formatBytes(library.stats.totalBytes)}). Your original '
                    'gallery photos stay untouched.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      onPressed: () => _eraseLibrary(context),
                      style: FilledButton.styleFrom(
                        backgroundColor: c.danger,
                        foregroundColor: c.onDanger,
                      ),
                      icon: const Icon(Icons.delete_forever_outlined),
                      label: const Text('Erase library'),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            const SettingsNote(
              text:
                  'Storage controls for thumbnail caches and parallel OCR '
                  'workers are planned. Today thumbnails are rebuilt with each '
                  'import and removed when a photo is deleted.',
              icon: Icons.info_outline,
            ),
          ],
        );
      },
    );
  }
}

class _ServiceStatusRow extends StatelessWidget {
  const _ServiceStatusRow({
    required this.label,
    required this.value,
    required this.active,
  });

  final String label;
  final String value;
  final bool active;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: c.surface2,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              color: c.textSecondary,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            style: TextStyle(
              fontSize: 12,
              color: active ? c.positive : c.muted,
              fontWeight: active ? FontWeight.w600 : FontWeight.w400,
            ),
          ),
        ],
      ),
    );
  }
}
