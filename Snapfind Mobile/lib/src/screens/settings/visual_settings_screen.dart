import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/groups_provider.dart';
import '../../state/settings_provider.dart';
import '../../widgets/settings_widgets.dart';
import '../../widgets/snap_badge.dart';

/// Visual search settings: on-device look-alike grouping with a configurable
/// similarity threshold. Visual/semantic CLIP search is clearly marked planned.
class VisualSettingsScreen extends StatelessWidget {
  const VisualSettingsScreen({super.key});

  Future<void> _rebuild(BuildContext context) async {
    final groups = context.read<GroupsProvider>();
    final count = await groups.rebuild();
    if (!context.mounted) return;
    final error = groups.error;
    final message =
        error ??
        (count > 0
            ? 'Found $count look-alike group${count == 1 ? '' : 's'}.'
            : 'No look-alike groups found with this threshold. Try moving '
                  'the slider toward Looser.');
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'Visual search',
      contentBuilder: (context, c) {
        final settings = context.watch<SettingsProvider>();
        final groups = context.watch<GroupsProvider>();
        final similarity = settings.groupSimilarityPercent;

        return ListView(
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
                          'Group look-alike photos',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                            color: c.text,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      const SnapBadge(label: 'On device'),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Finds bursts, duplicates and the same scene by comparing '
                    'a 64-bit visual fingerprint stored on this device. '
                    'Nothing is uploaded. Groups exist only inside SnapFind — '
                    'your files stay where they are.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: c.surface2,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      '${groups.groups.length} '
                      'group${groups.groups.length == 1 ? '' : 's'} · '
                      '${groups.totalGroupedImages} '
                      'photo${groups.totalGroupedImages == 1 ? '' : 's'} grouped',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: c.textSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'How alike photos must be',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: c.text,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Higher means fewer, more certain groups. '
                    'Currently $similarity%.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Slider(
                    value: similarity.toDouble().clamp(63, 94),
                    min: 63,
                    max: 94,
                    divisions: 31,
                    label: '$similarity%',
                    onChanged: (value) {
                      final bits = (64 - (value / 100 * 64)).round().clamp(
                        SettingsProvider.minGroupThresholdBits,
                        SettingsProvider.maxGroupThresholdBits,
                      );
                      settings.setGroupThresholdBits(bits);
                    },
                  ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Looser',
                        style: TextStyle(fontSize: 11.5, color: c.muted),
                      ),
                      Text(
                        'Stricter',
                        style: TextStyle(fontSize: 11.5, color: c.muted),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      onPressed: groups.isRebuilding
                          ? null
                          : () => _rebuild(context),
                      icon: groups.isRebuilding
                          ? SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: c.onAccent,
                              ),
                            )
                          : const Icon(Icons.auto_awesome_mosaic_outlined),
                      label: Text(
                        groups.isRebuilding
                            ? 'Grouping…'
                            : 'Group look-alike photos',
                      ),
                    ),
                  ),
                  if (groups.isRebuilding) ...[
                    const SizedBox(height: 10),
                    const LinearProgressIndicator(minHeight: 3),
                  ],
                  const SizedBox(height: 8),
                  Text(
                    'Changing the threshold takes effect the next time you '
                    'group or re-group.',
                    style: TextStyle(fontSize: 12, color: c.muted),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            const SettingsNote(
              text:
                  'Look-alike grouping runs fully on this device. Only the '
                  'threshold preference is saved; photos are never uploaded.',
              icon: Icons.lock_outline,
              tone: SettingsNoteTone.local,
            ),
            const SizedBox(height: 12),
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Search by what images look like',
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
                    'CLIP visual search and search-by-image are not part of '
                    'the mobile MVP yet. Only on-device look-alike grouping '
                    'is available today.',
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
