import 'package:flutter/material.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../config/app_config.dart';
import '../../theme/snap_tokens.dart';
import '../../widgets/settings_widgets.dart';
import '../../widgets/snap_badge.dart';

/// About screen: version, local-first privacy notes, on-device stack and
/// open-source licenses. Planned items are marked, never shown as working.
class AboutSettingsScreen extends StatefulWidget {
  const AboutSettingsScreen({super.key});

  @override
  State<AboutSettingsScreen> createState() => _AboutSettingsScreenState();
}

class _AboutSettingsScreenState extends State<AboutSettingsScreen> {
  String? _version;

  @override
  void initState() {
    super.initState();
    _loadVersion();
  }

  Future<void> _loadVersion() async {
    try {
      final info = await PackageInfo.fromPlatform();
      if (!mounted) return;
      setState(() {
        _version =
            '${info.version} (build ${info.buildNumber}) · ${info.appName}';
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _version = '0.1.0');
    }
  }

  void _openLicenses() {
    showLicensePage(
      context: context,
      applicationName: 'SnapFind Mobile',
      applicationVersion: _version ?? '0.1.0',
      applicationIcon: Padding(
        padding: const EdgeInsets.all(12),
        child: Icon(
          Icons.find_in_page_outlined,
          size: 40,
          color: SnapColors.of(context).accent,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'About',
      contentBuilder: (context, c) => ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
        children: [
          SettingsCard(
            child: Row(
              children: [
                Container(
                  width: 52,
                  height: 52,
                  decoration: BoxDecoration(
                    color: c.accentSoft,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  alignment: Alignment.center,
                  child: Icon(
                    Icons.find_in_page_outlined,
                    size: 28,
                    color: c.accent,
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'SnapFind Mobile',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w700,
                          color: c.text,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        _version ?? 'Loading version…',
                        style: TextStyle(fontSize: 12.5, color: c.muted),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        'Find any photo by the text inside it — on your device.',
                        style: TextStyle(
                          fontSize: 12.5,
                          height: 1.4,
                          color: c.muted,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          const SettingsNote(
            text:
                'Local-first by design. Imported photos, recognised text, '
                'tags, groups and saved searches are stored in SnapFind’s '
                'private app storage on this device and are not uploaded.',
            icon: Icons.lock_outline,
            tone: SettingsNoteTone.local,
          ),
          const SettingsSectionHeader('How it works'),
          SettingsCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _InfoRow(
                  icon: Icons.document_scanner_outlined,
                  title: 'On-device text recognition',
                  body:
                      'Google ML Kit reads text from your photos on this '
                      'device using the scripts you pick in Language & region.',
                ),
                const SizedBox(height: 14),
                _InfoRow(
                  icon: Icons.storage_outlined,
                  title: 'Local SQLite + FTS5 index',
                  body:
                      'Photos, OCR text, tags, saved searches and groups live '
                      'in a local SQLite database with a full-text search '
                      'index (with a LIKE fallback if FTS5 is unavailable).',
                ),
                const SizedBox(height: 14),
                _InfoRow(
                  icon: Icons.auto_awesome_mosaic_outlined,
                  title: 'Look-alike grouping',
                  body:
                      'Groups compare a 64-bit average-hash fingerprint '
                      'computed on import. No visual search model is bundled '
                      'in this MVP.',
                ),
              ],
            ),
          ),
          const SettingsSectionHeader('Optional & planned'),
          SettingsCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Cloud features',
                        style: TextStyle(
                          fontSize: 14.5,
                          fontWeight: FontWeight.w600,
                          color: c.text,
                        ),
                      ),
                    ),
                    const SnapBadge(
                      label: 'Optional',
                      kind: SnapBadgeKind.optional,
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  AppConfig.supabaseConfigured
                      ? 'This build includes optional Supabase account support '
                            '(Account). Gallery sharing, Jina ranking, cloud OCR '
                            'and device sync are not part of the mobile MVP '
                            'yet.'
                      : 'This build is local-only. Cloud OCR, Jina ranking, '
                            'gallery sharing, device sync and semantic/face '
                            'search are planned but not available yet.',
                  style: TextStyle(fontSize: 13, height: 1.45, color: c.muted),
                ),
              ],
            ),
          ),
          const SettingsSectionHeader('Legal & open source'),
          SettingsCard(
            padding: EdgeInsets.zero,
            child: Column(
              children: [
                _TapRow(
                  icon: Icons.description_outlined,
                  title: 'Open-source licenses',
                  trailing: const Icon(Icons.chevron_right, size: 20),
                  onTap: _openLicenses,
                ),
                Divider(height: 1, indent: 16, endIndent: 16, color: c.border),
                _TapRow(
                  icon: Icons.article_outlined,
                  title: 'Licenses & notices',
                  subtitle: 'Includes the Noto Sans Devanagari OFL license',
                  onTap: _openLicenses,
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          const SettingsNote(
            text:
                'Exporting diagnostics from the app is planned and is not '
                'available in this MVP.',
            icon: Icons.info_outline,
          ),
        ],
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.icon, required this.title, required this.body});

  final IconData icon;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 19, color: c.accent),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  color: c.text,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                body,
                style: TextStyle(fontSize: 12.5, height: 1.45, color: c.muted),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _TapRow extends StatelessWidget {
  const _TapRow({
    required this.icon,
    required this.title,
    required this.onTap,
    this.subtitle,
    this.trailing,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          child: Row(
            children: [
              Icon(icon, size: 20, color: c.muted),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      title,
                      style: TextStyle(
                        fontSize: 14.5,
                        fontWeight: FontWeight.w600,
                        color: c.text,
                      ),
                    ),
                    if (subtitle != null) ...[
                      const SizedBox(height: 2),
                      Text(
                        subtitle!,
                        style: TextStyle(fontSize: 12.5, color: c.muted),
                      ),
                    ],
                  ],
                ),
              ),
              IconTheme.merge(
                data: IconThemeData(color: c.muted),
                child: trailing ?? const SizedBox.shrink(),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
