import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import '../theme/snap_tokens.dart';
import 'snap_badge.dart';

/// Re-applies the neutral settings palette (charcoal in dark mode, slate in
/// light mode) to its subtree. Settings screens are pushed inside this surface
/// so dialogs, sheets and menus inherit the same tokens.
class SettingsSurface extends StatelessWidget {
  const SettingsSurface({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    return Theme(data: AppTheme.settingsTheme(brightness), child: child);
  }
}

/// Standard settings sub-screen: settings palette, top-left back arrow and a
/// scrollable single-column body with 16px gutters.
class SettingsPage extends StatelessWidget {
  const SettingsPage({
    super.key,
    required this.title,
    required this.contentBuilder,
    this.actions,
  });

  final String title;
  final List<Widget>? actions;
  final Widget Function(BuildContext context, SnapColors tokens) contentBuilder;

  @override
  Widget build(BuildContext context) {
    return SettingsSurface(
      child: Builder(
        builder: (context) {
          final tokens = SnapColors.of(context);
          return Scaffold(
            backgroundColor: tokens.canvas,
            appBar: AppBar(
              backgroundColor: tokens.canvas,
              title: Text(
                title,
                style: TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                  color: tokens.text,
                ),
              ),
              actions: actions,
            ),
            body: Builder(
              builder: (context) => contentBuilder(context, tokens),
            ),
          );
        },
      ),
    );
  }
}

/// Uppercase section overline used in settings lists and cards.
class SettingsSectionHeader extends StatelessWidget {
  const SettingsSectionHeader(this.title, {super.key, this.padding});

  final String title;
  final EdgeInsetsGeometry? padding;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Padding(
      padding:
          padding ?? const EdgeInsets.fromLTRB(4, 20, 4, 8),
      child: Text(
        title.toUpperCase(),
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          letterSpacing: 0.9,
          color: c.muted,
        ),
      ),
    );
  }
}

/// Rounded surface card (12px radius, 1px border) used by settings controls.
class SettingsCard extends StatelessWidget {
  const SettingsCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.onTap,
    this.color,
    this.borderColor,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color? color;
  final Color? borderColor;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    final radius = BorderRadius.circular(12);
    final content = Padding(padding: padding, child: child);
    final shape = RoundedRectangleBorder(
      borderRadius: radius,
      side: BorderSide(color: borderColor ?? c.border),
    );
    if (onTap == null) {
      return DecoratedBox(
        decoration: BoxDecoration(
          color: color ?? c.card,
          borderRadius: radius,
          border: Border.all(color: borderColor ?? c.border),
        ),
        child: content,
      );
    }
    return Material(
      color: color ?? c.card,
      shape: shape,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        splashColor: c.accentSoft,
        highlightColor: c.hover,
        child: content,
      ),
    );
  }
}

/// Full-width navigation card: title + description left, optional badge and
/// chevron right.
class SettingsNavCard extends StatelessWidget {
  const SettingsNavCard({
    super.key,
    required this.title,
    required this.description,
    this.onTap,
    this.badge,
    this.badgeKind = SnapBadgeKind.local,
    this.icon,
  });

  final String title;
  final String description;
  final VoidCallback? onTap;
  final String? badge;
  final SnapBadgeKind badgeKind;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return SettingsCard(
      onTap: onTap,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 44),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 20, color: c.muted),
              const SizedBox(width: 12),
            ],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: c.text,
                      height: 1.25,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    description,
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.4,
                      color: c.muted,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            if (badge != null) ...[
              SnapBadge(label: badge!, kind: badgeKind),
              const SizedBox(width: 6),
            ],
            if (onTap != null) Icon(Icons.chevron_right, size: 20, color: c.muted),
          ],
        ),
      ),
    );
  }
}

/// Card with a title, helper description and a pill switch with an On/Off
/// caption, matching the SnapFind settings control card.
class SettingsSwitchCard extends StatelessWidget {
  const SettingsSwitchCard({
    super.key,
    required this.title,
    required this.description,
    required this.value,
    required this.onChanged,
    this.badge,
    this.badgeKind = SnapBadgeKind.local,
  });

  final String title;
  final String description;
  final bool value;
  final ValueChanged<bool>? onChanged;
  final String? badge;
  final SnapBadgeKind badgeKind;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return SettingsCard(
      onTap: onChanged == null ? null : () => onChanged!(!value),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(
                        title,
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                          color: c.text,
                          height: 1.25,
                        ),
                      ),
                    ),
                    if (badge != null) ...[
                      const SizedBox(width: 8),
                      SnapBadge(label: badge!, kind: badgeKind),
                    ],
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  description,
                  style: TextStyle(fontSize: 13, height: 1.45, color: c.muted),
                ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Switch(
                value: value,
                onChanged: onChanged,
              ),
              const SizedBox(height: 2),
              Text(
                value ? 'On' : 'Off',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w500,
                  color: c.muted,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Small informational banner for privacy notes, plans and helper captions.
class SettingsNote extends StatelessWidget {
  const SettingsNote({
    super.key,
    required this.text,
    this.icon = Icons.info_outline,
    this.tone = SettingsNoteTone.neutral,
  });

  final String text;
  final IconData icon;
  final SettingsNoteTone tone;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    final (Color bg, Color fg, Color border) = switch (tone) {
      SettingsNoteTone.neutral => (c.surface2, c.muted, c.border),
      SettingsNoteTone.local => (
        c.badgeLocalBg,
        c.badgeLocalText,
        c.badgeLocalBg,
      ),
      SettingsNoteTone.optional => (
        c.badgeOptionalBg,
        c.badgeOptionalText,
        c.badgeOptionalBg,
      ),
      SettingsNoteTone.danger => (
        c.danger.withValues(alpha: 0.14),
        c.danger,
        c.danger.withValues(alpha: 0.35),
      ),
    };
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 18, color: fg),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: TextStyle(fontSize: 12.5, height: 1.45, color: fg),
            ),
          ),
        ],
      ),
    );
  }
}

enum SettingsNoteTone { neutral, local, optional, danger }
