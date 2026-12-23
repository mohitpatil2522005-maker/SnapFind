import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/ocr_script.dart';
import '../../state/settings_provider.dart';
import '../../utils/format.dart';
import '../../widgets/settings_widgets.dart';

/// OCR script selection plus regional format information.
class LanguageSettingsScreen extends StatelessWidget {
  const LanguageSettingsScreen({super.key});

  void _toggleScript(BuildContext context, OcrScript script, bool selected) {
    final settings = context.read<SettingsProvider>();
    final current = settings.ocrScripts;
    if (!selected && current.length == 1 && current.contains(script)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Keep at least one script selected.')),
      );
      return;
    }
    final next = [...current];
    if (selected) {
      if (!next.contains(script)) next.add(script);
    } else {
      next.remove(script);
    }
    settings.setOcrScripts(next);
  }

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'Language & region',
      contentBuilder: (context, c) {
        final settings = context.watch<SettingsProvider>();
        final selected = settings.ocrScripts;
        final locale = Localizations.localeOf(context).toLanguageTag();
        final sample = formatDateTime(DateTime.now().millisecondsSinceEpoch);

        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            const SettingsSectionHeader(
              'Text recognition scripts',
              padding: EdgeInsets.fromLTRB(4, 0, 4, 8),
            ),
            Text(
              'Choose the scripts ML Kit should read on-device. Each selected '
              'script runs on every photo, so fewer scripts are faster. At '
              'least one script stays selected.',
              style: TextStyle(fontSize: 13, height: 1.45, color: c.muted),
            ),
            const SizedBox(height: 12),
            SettingsCard(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Column(
                children: [
                  for (var i = 0; i < OcrScript.values.length; i++) ...[
                    if (i > 0)
                      Divider(
                        height: 1,
                        indent: 12,
                        endIndent: 12,
                        color: c.border,
                      ),
                    CheckboxListTile(
                      value: selected.contains(OcrScript.values[i]),
                      onChanged: (value) => _toggleScript(
                        context,
                        OcrScript.values[i],
                        value ?? false,
                      ),
                      controlAffinity: ListTileControlAffinity.trailing,
                      activeColor: c.accent,
                      checkColor: c.onAccent,
                      side: BorderSide(color: c.muted, width: 1.5),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(8),
                      ),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 2,
                      ),
                      title: Text(
                        OcrScript.values[i].label,
                        style: TextStyle(
                          fontSize: 14.5,
                          fontWeight: FontWeight.w600,
                          color: c.text,
                        ),
                      ),
                      subtitle: Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          OcrScript.values[i].hint,
                          style: TextStyle(
                            fontSize: 12.5,
                            height: 1.4,
                            color: c.muted,
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 12),
            const SettingsNote(
              text:
                  'New imports use the updated scripts. To apply them to photos '
                  'already in your library, run Re-index all photos in '
                  'Indexing.',
              icon: Icons.info_outline,
            ),
            const SettingsSectionHeader('Region & formats'),
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Text(
                          'Interface language',
                          style: TextStyle(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w600,
                            color: c.text,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Text(
                        'English',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: c.textSecondary,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Additional interface languages are planned.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Divider(color: c.border, height: 1),
                  const SizedBox(height: 14),
                  Text(
                    'Date & time format',
                    style: TextStyle(
                      fontSize: 14.5,
                      fontWeight: FontWeight.w600,
                      color: c.text,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Uses your device region ($locale).',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    sample,
                    style: TextStyle(
                      fontSize: 12.5,
                      color: c.textSecondary,
                      fontFamily: 'monospace',
                    ),
                  ),
                  const SizedBox(height: 14),
                  Divider(color: c.border, height: 1),
                  const SizedBox(height: 14),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Text(
                          'Text direction',
                          style: TextStyle(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w600,
                            color: c.text,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Text(
                        'Left to right',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: c.textSecondary,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Right-to-left layouts for Arabic, Hebrew and Urdu are '
                    'planned.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}
