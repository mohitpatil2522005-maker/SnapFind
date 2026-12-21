import 'package:flutter/material.dart';

/// SnapFind colour tokens mirrored from the desktop app
/// (`SnapFind/src/styles/global.css`).
///
/// The library surfaces use the midnight-navy palette (`#0F111A` canvas) and
/// the settings surfaces use the neutral charcoal palette (`#181818` canvas).
/// Light variants exist for both so the appearance setting can switch freely.
@immutable
class SnapColors extends ThemeExtension<SnapColors> {
  const SnapColors({
    required this.canvas,
    required this.card,
    required this.surface2,
    required this.hover,
    required this.border,
    required this.focus,
    required this.text,
    required this.textSecondary,
    required this.muted,
    required this.accent,
    required this.accentHover,
    required this.accentSoft,
    required this.onAccent,
    required this.field,
    required this.button,
    required this.buttonHover,
    required this.disabled,
    required this.disabledText,
    required this.positive,
    required this.warning,
    required this.danger,
    required this.onDanger,
    required this.info,
    required this.badgeLocalBg,
    required this.badgeLocalText,
    required this.badgeOptionalBg,
    required this.badgeOptionalText,
    this.isSettingsSurface = false,
  });

  final Color canvas;
  final Color card;
  final Color surface2;
  final Color hover;
  final Color border;
  final Color focus;
  final Color text;
  final Color textSecondary;
  final Color muted;
  final Color accent;
  final Color accentHover;
  final Color accentSoft;
  final Color onAccent;
  final Color field;
  final Color button;
  final Color buttonHover;
  final Color disabled;
  final Color disabledText;
  final Color positive;
  final Color warning;
  final Color danger;
  final Color onDanger;
  final Color info;
  final Color badgeLocalBg;
  final Color badgeLocalText;
  final Color badgeOptionalBg;
  final Color badgeOptionalText;
  final bool isSettingsSurface;

  static const SnapColors lightLibrary = SnapColors(
    canvas: Color(0xFFF8FAFC),
    card: Color(0xFFFFFFFF),
    surface2: Color(0xFFF1F5F9),
    hover: Color(0xFFF1F5F9),
    border: Color(0xFFE2E8F0),
    focus: Color(0xFF4F46E5),
    text: Color(0xFF0F172A),
    textSecondary: Color(0xFF475569),
    muted: Color(0xFF64748B),
    accent: Color(0xFF4F46E5),
    accentHover: Color(0xFF4338CA),
    accentSoft: Color(0x1F4F46E5),
    onAccent: Color(0xFFFFFFFF),
    field: Color(0xFFFFFFFF),
    button: Color(0xFFF1F5F9),
    buttonHover: Color(0xFFE2E8F0),
    disabled: Color(0xFFE2E8F0),
    disabledText: Color(0xFF64748B),
    positive: Color(0xFF16A34A),
    warning: Color(0xFFD97706),
    danger: Color(0xFFDC2626),
    onDanger: Color(0xFFFFFFFF),
    info: Color(0xFF2563EB),
    badgeLocalBg: Color(0xFFD6F3E0),
    badgeLocalText: Color(0xFF134E2A),
    badgeOptionalBg: Color(0xFFF5E6C4),
    badgeOptionalText: Color(0xFF5C4312),
  );

  static const SnapColors darkLibrary = SnapColors(
    canvas: Color(0xFF0F111A),
    card: Color(0xFF1A1D29),
    surface2: Color(0xFF222636),
    hover: Color(0xFF272C3F),
    border: Color(0xFF2A2F42),
    focus: Color(0xFF6366F1),
    text: Color(0xFFF3F4F6),
    textSecondary: Color(0xFFCBD5E1),
    muted: Color(0xFF9CA3AF),
    accent: Color(0xFF6366F1),
    accentHover: Color(0xFF5B61F6),
    accentSoft: Color(0x296366F1),
    onAccent: Color(0xFFFFFFFF),
    field: Color(0xFF141722),
    button: Color(0xFF222636),
    buttonHover: Color(0xFF2C3147),
    disabled: Color(0xFF1E2230),
    disabledText: Color(0xFF6B7280),
    positive: Color(0xFF4ADE80),
    warning: Color(0xFFF59E0B),
    danger: Color(0xFFF28B82),
    onDanger: Color(0xFF3F1311),
    info: Color(0xFF78B3F2),
    badgeLocalBg: Color(0xFFD6F3E0),
    badgeLocalText: Color(0xFF134E2A),
    badgeOptionalBg: Color(0xFFF5E6C4),
    badgeOptionalText: Color(0xFF5C4312),
  );

  static const SnapColors lightSettings = SnapColors(
    canvas: Color(0xFFF8FAFC),
    card: Color(0xFFFFFFFF),
    surface2: Color(0xFFF1F5F9),
    hover: Color(0xFFF1F5F9),
    border: Color(0xFFE2E8F0),
    focus: Color(0xFF2563EB),
    text: Color(0xFF0F172A),
    textSecondary: Color(0xFF475569),
    muted: Color(0xFF64748B),
    accent: Color(0xFF2563EB),
    accentHover: Color(0xFF1D4ED8),
    accentSoft: Color(0x1F2563EB),
    onAccent: Color(0xFFFFFFFF),
    field: Color(0xFFFFFFFF),
    button: Color(0xFFF1F5F9),
    buttonHover: Color(0xFFE2E8F0),
    disabled: Color(0xFFE2E8F0),
    disabledText: Color(0xFF64748B),
    positive: Color(0xFF16A34A),
    warning: Color(0xFFD97706),
    danger: Color(0xFFDC2626),
    onDanger: Color(0xFFFFFFFF),
    info: Color(0xFF2563EB),
    badgeLocalBg: Color(0xFFD6F3E0),
    badgeLocalText: Color(0xFF134E2A),
    badgeOptionalBg: Color(0xFFF5E6C4),
    badgeOptionalText: Color(0xFF5C4312),
    isSettingsSurface: true,
  );

  static const SnapColors darkSettings = SnapColors(
    canvas: Color(0xFF181818),
    card: Color(0xFF242424),
    surface2: Color(0xFF2C2C2C),
    hover: Color(0xFF2C2C2C),
    border: Color(0xFF333333),
    focus: Color(0xFF78B3F2),
    text: Color(0xFFF3F4F6),
    textSecondary: Color(0xFFD1D5DB),
    muted: Color(0xFF9CA3AF),
    accent: Color(0xFF78B3F2),
    accentHover: Color(0xFF5EA3EC),
    accentSoft: Color(0x2978B3F2),
    onAccent: Color(0xFF0F172A),
    field: Color(0xFF1B1B1B),
    button: Color(0xFF2C2C2C),
    buttonHover: Color(0xFF383838),
    disabled: Color(0xFF262626),
    disabledText: Color(0xFF6B7280),
    positive: Color(0xFF4ADE80),
    warning: Color(0xFFF59E0B),
    danger: Color(0xFFF28B82),
    onDanger: Color(0xFF3F1311),
    info: Color(0xFF78B3F2),
    badgeLocalBg: Color(0xFFD6F3E0),
    badgeLocalText: Color(0xFF134E2A),
    badgeOptionalBg: Color(0xFFF5E6C4),
    badgeOptionalText: Color(0xFF5C4312),
    isSettingsSurface: true,
  );

  static SnapColors library(Brightness brightness) =>
      brightness == Brightness.dark ? darkLibrary : lightLibrary;

  static SnapColors settings(Brightness brightness) =>
      brightness == Brightness.dark ? darkSettings : lightSettings;

  static SnapColors of(BuildContext context) {
    final theme = Theme.of(context);
    return theme.extension<SnapColors>() ?? library(theme.brightness);
  }

  @override
  SnapColors copyWith({
    Color? canvas,
    Color? card,
    Color? surface2,
    Color? hover,
    Color? border,
    Color? focus,
    Color? text,
    Color? textSecondary,
    Color? muted,
    Color? accent,
    Color? accentHover,
    Color? accentSoft,
    Color? onAccent,
    Color? field,
    Color? button,
    Color? buttonHover,
    Color? disabled,
    Color? disabledText,
    Color? positive,
    Color? warning,
    Color? danger,
    Color? onDanger,
    Color? info,
    Color? badgeLocalBg,
    Color? badgeLocalText,
    Color? badgeOptionalBg,
    Color? badgeOptionalText,
    bool? isSettingsSurface,
  }) => SnapColors(
    canvas: canvas ?? this.canvas,
    card: card ?? this.card,
    surface2: surface2 ?? this.surface2,
    hover: hover ?? this.hover,
    border: border ?? this.border,
    focus: focus ?? this.focus,
    text: text ?? this.text,
    textSecondary: textSecondary ?? this.textSecondary,
    muted: muted ?? this.muted,
    accent: accent ?? this.accent,
    accentHover: accentHover ?? this.accentHover,
    accentSoft: accentSoft ?? this.accentSoft,
    onAccent: onAccent ?? this.onAccent,
    field: field ?? this.field,
    button: button ?? this.button,
    buttonHover: buttonHover ?? this.buttonHover,
    disabled: disabled ?? this.disabled,
    disabledText: disabledText ?? this.disabledText,
    positive: positive ?? this.positive,
    warning: warning ?? this.warning,
    danger: danger ?? this.danger,
    onDanger: onDanger ?? this.onDanger,
    info: info ?? this.info,
    badgeLocalBg: badgeLocalBg ?? this.badgeLocalBg,
    badgeLocalText: badgeLocalText ?? this.badgeLocalText,
    badgeOptionalBg: badgeOptionalBg ?? this.badgeOptionalBg,
    badgeOptionalText: badgeOptionalText ?? this.badgeOptionalText,
    isSettingsSurface: isSettingsSurface ?? this.isSettingsSurface,
  );

  @override
  SnapColors lerp(ThemeExtension<SnapColors>? other, double t) {
    if (other is! SnapColors) return this;
    return t < 0.5 ? this : other;
  }
}
