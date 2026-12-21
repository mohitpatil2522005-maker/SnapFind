import 'package:flutter/material.dart';

import '../../theme/snap_tokens.dart';
import '../../widgets/settings_widgets.dart';
import '../../widgets/snap_badge.dart';

/// Planned feature screen: semantic ("search by meaning") search is not in the
/// mobile MVP. No fake toggles are shown.
class MeaningSettingsScreen extends StatelessWidget {
  const MeaningSettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'Search by meaning',
      contentBuilder: (context, c) => ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
        children: [
          SettingsCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Semantic search',
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                          color: c.text,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    const SnapBadge(
                      label: 'Planned',
                      kind: SnapBadgeKind.planned,
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  'Searching by meaning — finding a receipt when you type '
                  '“bill”, or a login screen when you type “sign in” — needs '
                  'an on-device embedding model or an optional cloud index. '
                  'Neither is part of the mobile MVP yet, so there is no '
                  'switch to turn on here.',
                  style: TextStyle(fontSize: 13, height: 1.45, color: c.muted),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          const SettingsNote(
            text:
                'Available today: word and phrase search across recognised '
                'text and file names, with folder/date filters and saved '
                'searches. Everything runs on this device.',
            icon: Icons.check_circle_outline,
            tone: SettingsNoteTone.local,
          ),
          const SettingsSectionHeader('Later on mobile'),
          SettingsCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _PlannedRow(
                  icon: Icons.translate,
                  text: 'Multilingual text embeddings on device',
                ),
                const SizedBox(height: 12),
                _PlannedRow(
                  icon: Icons.download_outlined,
                  text: 'One-time model download with a clear size shown first',
                ),
                const SizedBox(height: 12),
                _PlannedRow(
                  icon: Icons.cloud_outlined,
                  text:
                      'Optional cloud ranking that requires your explicit '
                      'consent before any text leaves the device',
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _PlannedRow extends StatelessWidget {
  const _PlannedRow({required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 18, color: c.muted),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            text,
            style: TextStyle(fontSize: 13, height: 1.4, color: c.textSecondary),
          ),
        ),
      ],
    );
  }
}
