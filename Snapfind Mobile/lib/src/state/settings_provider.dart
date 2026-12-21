import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/ocr_script.dart';

/// User preferences backed by [SharedPreferences].
///
/// Loaded synchronously from an already-initialised instance so the first
/// frame already has the right theme and onboarding state.
class SettingsProvider extends ChangeNotifier {
  SettingsProvider(this._prefs) {
    _load();
  }

  static const String _kThemeMode = 'theme_mode';
  static const String _kOnboarded = 'onboarded';
  static const String _kAutoOcr = 'ocr_auto_process';
  static const String _kOcrScripts = 'ocr_scripts';
  static const String _kGroupThreshold = 'visual_group_threshold_bits';

  static const ThemeMode defaultThemeMode = ThemeMode.dark;
  static const bool defaultAutoOcr = true;
  static const List<OcrScript> defaultOcrScripts = [OcrScript.latin];
  static const int defaultGroupThresholdBits = 10;
  static const int minGroupThresholdBits = 4;
  static const int maxGroupThresholdBits = 24;

  final SharedPreferences _prefs;

  ThemeMode _themeMode = defaultThemeMode;
  bool _onboarded = false;
  bool _autoOcr = defaultAutoOcr;
  List<OcrScript> _ocrScripts = defaultOcrScripts;
  int _groupThresholdBits = defaultGroupThresholdBits;

  ThemeMode get themeMode => _themeMode;
  bool get onboarded => _onboarded;
  bool get autoOcr => _autoOcr;
  List<OcrScript> get ocrScripts => List.unmodifiable(_ocrScripts);
  int get groupThresholdBits => _groupThresholdBits;

  /// Visual similarity percentage shown next to the threshold slider.
  int get groupSimilarityPercent =>
      ((64 - _groupThresholdBits) / 64 * 100).round();

  void _load() {
    _themeMode = _themeModeFromId(_prefs.getString(_kThemeMode));
    _onboarded = _prefs.getBool(_kOnboarded) ?? false;
    _autoOcr = _prefs.getBool(_kAutoOcr) ?? defaultAutoOcr;
    _ocrScripts = _parseScripts(_prefs.getString(_kOcrScripts));
    final stored =
        _prefs.getInt(_kGroupThreshold) ?? defaultGroupThresholdBits;
    _groupThresholdBits = stored
        .clamp(minGroupThresholdBits, maxGroupThresholdBits)
        .toInt();
  }

  Future<void> completeOnboarding() async {
    if (_onboarded) return;
    _onboarded = true;
    notifyListeners();
    await _prefs.setBool(_kOnboarded, true);
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    if (_themeMode == mode) return;
    _themeMode = mode;
    notifyListeners();
    await _prefs.setString(_kThemeMode, _themeModeId(mode));
  }

  Future<void> setAutoOcr(bool value) async {
    if (_autoOcr == value) return;
    _autoOcr = value;
    notifyListeners();
    await _prefs.setBool(_kAutoOcr, value);
  }

  Future<void> setOcrScripts(List<OcrScript> scripts) async {
    if (scripts.isEmpty) return; // At least one OCR script stays selected.
    final unique = <OcrScript>{
      for (final script in OcrScript.values)
        if (scripts.contains(script)) script,
    }.toList();
    if (unique.isEmpty) return;
    _ocrScripts = unique;
    notifyListeners();
    await _prefs.setString(
      _kOcrScripts,
      _ocrScripts.map((script) => script.id).join(','),
    );
  }

  Future<void> setGroupThresholdBits(int bits) async {
    final clamped = bits
        .clamp(minGroupThresholdBits, maxGroupThresholdBits)
        .toInt();
    if (_groupThresholdBits == clamped) return;
    _groupThresholdBits = clamped;
    notifyListeners();
    await _prefs.setInt(_kGroupThreshold, clamped);
  }

  /// Resets configurable preferences but keeps onboarding completed.
  Future<void> resetDefaults() async {
    _themeMode = defaultThemeMode;
    _autoOcr = defaultAutoOcr;
    _ocrScripts = defaultOcrScripts;
    _groupThresholdBits = defaultGroupThresholdBits;
    notifyListeners();
    await Future.wait([
      _prefs.setString(_kThemeMode, _themeModeId(defaultThemeMode)),
      _prefs.setBool(_kAutoOcr, defaultAutoOcr),
      _prefs.setString(
        _kOcrScripts,
        defaultOcrScripts.map((script) => script.id).join(','),
      ),
      _prefs.setInt(_kGroupThreshold, defaultGroupThresholdBits),
    ]);
  }

  static String _themeModeId(ThemeMode mode) => switch (mode) {
    ThemeMode.system => 'system',
    ThemeMode.light => 'light',
    ThemeMode.dark => 'dark',
  };

  static ThemeMode _themeModeFromId(String? id) => switch (id) {
    'light' => ThemeMode.light,
    'system' => ThemeMode.system,
    'dark' => ThemeMode.dark,
    _ => defaultThemeMode,
  };

  static List<OcrScript> _parseScripts(String? raw) {
    if (raw == null || raw.trim().isEmpty) return defaultOcrScripts;
    final parsed = raw
        .split(',')
        .map((id) => OcrScriptX.fromId(id.trim()))
        .whereType<OcrScript>()
        .toList();
    if (parsed.isEmpty) return defaultOcrScripts;
    return [
      for (final script in OcrScript.values)
        if (parsed.contains(script)) script,
    ];
  }
}
