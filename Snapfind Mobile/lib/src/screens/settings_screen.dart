import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/library_provider.dart';
import '../theme/snap_tokens.dart';
import '../widgets/settings_widgets.dart';
import '../widgets/snap_badge.dart';
import 'settings/about_settings_screen.dart';
import 'settings/account_settings_screen.dart';
import 'settings/advanced_settings_screen.dart';
import 'settings/face_settings_screen.dart';
import 'settings/folders_settings_screen.dart';
import 'settings/general_settings_screen.dart';
import 'settings/indexing_settings_screen.dart';
import 'settings/language_settings_screen.dart';
import 'settings/meaning_settings_screen.dart';
import 'settings/visual_settings_screen.dart';

/// Settings hub tab. Uses the neutral charcoal settings palette and opens every
/// option in a full-screen pushed sub-screen.
class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  void _push(BuildContext context, Widget screen) {
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => screen));
  }

  @override
  Widget build(BuildContext context) {
    return SettingsSurface(
      child: Builder(
        builder: (context) {
          final c = SnapColors.of(context);
          final stats = context.watch<LibraryProvider>().stats;
          final folderLabel = stats.folderCount == 1 ? 'folder' : 'folders';
          final imageLabel = stats.total == 1 ? 'image' : 'images';
          return Scaffold(
            backgroundColor: c.canvas,
            body: SafeArea(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
                children: [
                  Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: c.border),
                        ),
                        alignment: Alignment.center,
                        child: const Icon(
                          Icons.find_in_page_outlined,
                          size: 22,
                          color: Color(0xFF4F46E5),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Text(
                        'SnapFind Settings',
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                          color: c.text,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 22),
                  Text(
                    'Settings',
                    style: TextStyle(
                      fontSize: 28,
                      fontWeight: FontWeight.w700,
                      color: c.text,
                      height: 1.1,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Pick an option to configure it.',
                    style: TextStyle(fontSize: 13, color: c.muted),
                  ),
                  _HubSection(
                    title: 'SEARCH & AI',
                    subtitle:
                        'How SnapFind understands your photos and searches them.',
                    children: [
                      SettingsNavCard(
                        title: 'Visual search',
                        description:
                            'Group look-alike photos on this device using a '
                            'visual fingerprint. Nothing is uploaded.',
                        badge: 'On device',
                        badgeKind: SnapBadgeKind.local,
                        onTap: () =>
                            _push(context, const VisualSettingsScreen()),
                      ),
                      SettingsNavCard(
                        title: 'Search by meaning',
                        description:
                            'Find photos by what they mean, not just exact '
                            'words. Not part of the mobile MVP yet.',
                        badge: 'Planned',
                        badgeKind: SnapBadgeKind.planned,
                        onTap: () =>
                            _push(context, const MeaningSettingsScreen()),
                      ),
                      SettingsNavCard(
                        title: 'Face search',
                        description:
                            'Find every photo of a person with on-device face '
                            'matching. Not part of the mobile MVP yet.',
                        badge: 'Planned',
                        badgeKind: SnapBadgeKind.planned,
                        onTap: () => _push(context, const FaceSettingsScreen()),
                      ),
                    ],
                  ),
                  _HubSection(
                    title: 'LIBRARY',
                    subtitle: 'Folders and on-device text indexing.',
                    children: [
                      SettingsNavCard(
                        title: 'Folders',
                        description:
                            'Folders created from where you imported photos. '
                            'Folder names work with in:folder search.',
                        onTap: () =>
                            _push(context, const FoldersSettingsScreen()),
                      ),
                      SettingsNavCard(
                        title: 'Indexing',
                        description:
                            'Track the on-device OCR queue, retry failed '
                            'photos and re-index text.',
                        onTap: () =>
                            _push(context, const IndexingSettingsScreen()),
                      ),
                    ],
                  ),
                  _HubSection(
                    title: 'APP',
                    subtitle:
                        'Appearance, OCR defaults, account and version '
                        'information.',
                    children: [
                      SettingsNavCard(
                        title: 'General',
                        description:
                            'Appearance, automatic text recognition and OCR '
                            'languages.',
                        onTap: () =>
                            _push(context, const GeneralSettingsScreen()),
                      ),
                      SettingsNavCard(
                        title: 'Language & region',
                        description:
                            'OCR scripts, regional date formats and text '
                            'direction.',
                        onTap: () =>
                            _push(context, const LanguageSettingsScreen()),
                      ),
                      SettingsNavCard(
                        title: 'Account',
                        description: 'Your account and local-only mode.',
                        onTap: () =>
                            _push(context, const AccountSettingsScreen()),
                      ),
                      SettingsNavCard(
                        title: 'About',
                        description:
                            'Version, privacy, local storage and open-source '
                            'licenses.',
                        onTap: () =>
                            _push(context, const AboutSettingsScreen()),
                      ),
                    ],
                  ),
                  _HubSection(
                    title: 'ADVANCED OPTIONS',
                    subtitle:
                        'Database controls, resetting and planned cloud features.',
                    children: [
                      SettingsNavCard(
                        title: 'Advanced',
                        description:
                            'Local database tools, erase library, reset '
                            'settings and planned cloud features.',
                        badge: 'Optional',
                        badgeKind: SnapBadgeKind.optional,
                        onTap: () =>
                            _push(context, const AdvancedSettingsScreen()),
                      ),
                    ],
                  ),
                  const SizedBox(height: 22),
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: c.surface2,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: c.border),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(Icons.storage_outlined, size: 18, color: c.muted),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${stats.folderCount} $folderLabel · '
                                '${stats.total} $imageLabel in your library',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: c.text,
                                ),
                              ),
                              const SizedBox(height: 3),
                              Text(
                                '${stats.searchable} searchable · everything '
                                'stays on this device',
                                style: TextStyle(fontSize: 12, color: c.muted),
                              ),
                            ],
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
      ),
    );
  }
}

class _HubSection extends StatelessWidget {
  const _HubSection({
    required this.title,
    required this.subtitle,
    required this.children,
  });

  final String title;
  final String subtitle;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSectionHeader(
          title,
          padding: const EdgeInsets.fromLTRB(4, 24, 4, 4),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Text(
            subtitle,
            style: TextStyle(fontSize: 12.5, height: 1.4, color: c.muted),
          ),
        ),
        const SizedBox(height: 10),
        for (var i = 0; i < children.length; i++) ...[
          if (i > 0) const SizedBox(height: 10),
          children[i],
        ],
      ],
    );
  }
}
