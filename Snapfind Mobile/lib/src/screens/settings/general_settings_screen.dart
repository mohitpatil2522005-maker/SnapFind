import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/ocr_script.dart';
import '../../state/settings_provider.dart';
import '../../theme/snap_tokens.dart';
import '../../widgets/settings_widgets.dart';
import 'language_settings_screen.dart';

/// General settings: appearance (System/Light/Dark), automatic on-device OCR
/// and a shortcut to recognition languages.
class GeneralSettingsScreen extends StatelessWidget {
  const GeneralSettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'General',
      contentBuilder: (context, c) {
        final settings = context.watch<SettingsProvider>();
        final scripts = settings.ocrScripts
            .map((script) => script.label)
            .join(', ');
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            const SettingsSectionHeader(
              'Appearance',
              padding: EdgeInsets.fromLTRB(4, 0, 4, 8),
            ),
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Appearance',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: c.text,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Dark, light, or follow your device setting.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 12),
                  _ThemeSegment(
                    value: settings.themeMode,
                    onChanged: settings.setThemeMode,
                  ),
                ],
              ),
            ),
            const SettingsSectionHeader('Text recognition'),
            SettingsSwitchCard(
              title: 'Recognise text automatically',
              description:
                  'Run on-device OCR (Google ML Kit) right after import and '
                  'when the app opens. When off, you can still start OCR from '
                  'Indexing or from a photo’s detail screen.',
              value: settings.autoOcr,
              onChanged: (value) => settings.setAutoOcr(value),
            ),
            const SizedBox(height: 12),
            SettingsNavCard(
              title: 'Recognition languages',
              description:
                  'Selected: $scripts. Choose which scripts the on-device OCR '
                  'reads.',
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => const LanguageSettingsScreen(),
                ),
              ),
            ),
            const SizedBox(height: 12),
            const SettingsNote(
              text:
                  'Automatic OCR runs while SnapFind is open. Background '
                  'indexing while the app is closed is planned.',
              icon: Icons.schedule,
            ),
          ],
        );
      },
    );
  }
}

class _ThemeSegment extends StatelessWidget {
  const _ThemeSegment({required this.value, required this.onChanged});

  final ThemeMode value;
  final ValueChanged<ThemeMode> onChanged;

  static const _options = <({ThemeMode mode, String label, IconData icon})>[
    (
      mode: ThemeMode.system,
      label: 'System',
      icon: Icons.brightness_auto_outlined,
    ),
    (mode: ThemeMode.light, label: 'Light', icon: Icons.light_mode_outlined),
    (mode: ThemeMode.dark, label: 'Dark', icon: Icons.dark_mode_outlined),
  ];

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: c.surface2,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: c.border),
      ),
      child: Row(
        children: [
          for (final option in _options)
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 1),
                child: Semantics(
                  button: true,
                  selected: value == option.mode,
                  label: option.label,
                  child: InkWell(
                    onTap: () => onChanged(option.mode),
                    borderRadius: BorderRadius.circular(8),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 150),
                      constraints: const BoxConstraints(
                        minHeight: 44,
                        minWidth: 44,
                      ),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: value == option.mode
                            ? c.accent
                            : Colors.transparent,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            option.icon,
                            size: 16,
                            color: value == option.mode
                                ? c.onAccent
                                : c.textSecondary,
                          ),
                          const SizedBox(width: 4),
                          Text(
                            option.label,
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: value == option.mode
                                  ? FontWeight.w700
                                  : FontWeight.w500,
                              color: value == option.mode
                                  ? c.onAccent
                                  : c.textSecondary,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
