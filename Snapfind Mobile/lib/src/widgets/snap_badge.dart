import 'package:flutter/material.dart';

import '../theme/snap_tokens.dart';

enum SnapBadgeKind { local, optional, planned, neutral }

/// Small pill badge used across the UI ("On device", "Optional", "Planned").
class SnapBadge extends StatelessWidget {
  const SnapBadge({
    super.key,
    required this.label,
    this.kind = SnapBadgeKind.local,
  });

  final String label;
  final SnapBadgeKind kind;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    final (Color bg, Color fg) = switch (kind) {
      SnapBadgeKind.local => (c.badgeLocalBg, c.badgeLocalText),
      SnapBadgeKind.optional ||
      SnapBadgeKind.planned => (c.badgeOptionalBg, c.badgeOptionalText),
      SnapBadgeKind.neutral => (c.surface2, c.textSecondary),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: fg,
          fontSize: 11,
          fontWeight: FontWeight.w600,
          height: 1.2,
          letterSpacing: 0.1,
        ),
      ),
    );
  }
}
