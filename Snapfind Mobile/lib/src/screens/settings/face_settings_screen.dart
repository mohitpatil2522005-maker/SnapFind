import 'package:flutter/material.dart';

import '../../theme/snap_tokens.dart';
import '../../widgets/settings_widgets.dart';
import '../../widgets/snap_badge.dart';

/// Planned feature screen: face search is not in the mobile MVP. No fake
/// toggles, download buttons or index actions are shown.
class FaceSettingsScreen extends StatelessWidget {
  const FaceSettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'Face search',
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
                        'Find photos of a person on device',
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
                  'Face detection, local face matching and named people are '
                  'planned but not part of the mobile MVP. No face models are '
                  'downloaded and no faces are analysed today.',
                  style: TextStyle(fontSize: 13, height: 1.45, color: c.muted),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          const SettingsNote(
            text:
                'Your photos are still private: face search will be designed '
                'to run on this device, and nothing is uploaded today.',
            icon: Icons.lock_outline,
            tone: SettingsNoteTone.local,
          ),
          const SettingsSectionHeader('Later on mobile'),
          SettingsCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _PlannedRow(
                  icon: Icons.face_retouching_natural_outlined,
                  text: 'On-device face detection and local embedding model',
                ),
                const SizedBox(height: 12),
                _PlannedRow(
                  icon: Icons.groups_outlined,
                  text: 'Named people and photo groups per person',
                ),
                const SizedBox(height: 12),
                _PlannedRow(
                  icon: Icons.delete_outline,
                  text:
                      'A dedicated delete-face-index action that never '
                      'touches your photos',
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
