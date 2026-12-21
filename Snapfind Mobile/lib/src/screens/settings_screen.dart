import 'package:flutter/material.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/ocr_script.dart';
import '../state/app_state.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  bool _cloudOcrEnabled = false;
  int _thumbnailSize = 320;
  late Future<PackageInfo> _packageInfo;

  @override
  void initState() {
    super.initState();
    _packageInfo = PackageInfo.fromPlatform();
    _loadSettings();
  }

  Future<void> _loadSettings() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    setState(() {
      _cloudOcrEnabled = prefs.getBool('cloud_ocr_enabled') ?? false;
      _thumbnailSize = prefs.getInt('thumbnail_size') ?? 320;
    });
  }

  Future<void> _saveBool(String key, bool value) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(key, value);
  }

  Future<void> _saveInt(String key, int value) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(key, value);
  }

  void _toggleScript(OcrScript script, bool selected) {
    final appState = context.read<AppState>();
    final current = List<OcrScript>.from(appState.ocrScripts);
    if (selected) {
      if (!current.contains(script)) current.add(script);
    } else {
      current.remove(script);
    }
    // At least one script must stay selected; AppState also guards this.
    appState.setOcrScripts(current);
  }

  @override
  Widget build(BuildContext context) {
    final appState = context.watch<AppState>();

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        padding: const EdgeInsets.symmetric(vertical: 8),
        children: [
          const _SectionHeader('Appearance'),
          SwitchListTile(
            title: const Text('Dark mode'),
            value: appState.darkMode,
            onChanged: appState.setDarkMode,
          ),
          const _SectionHeader('OCR (on-device)'),
          SwitchListTile(
            title: const Text('Recognise text automatically'),
            subtitle: const Text('Run on-device OCR right after import'),
            value: appState.autoOcr,
            onChanged: appState.setAutoOcr,
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 8, 16, 4),
            child: Text(
              'Languages / scripts',
              style: TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
          ...OcrScript.values.map((script) {
            final selected = appState.ocrScripts.contains(script);
            return CheckboxListTile(
              title: Text(script.label),
              subtitle: Text(script.hint),
              value: selected,
              onChanged: (v) => _toggleScript(script, v ?? false),
            );
          }),
          const _SectionHeader('Images'),
          ListTile(
            title: const Text('Thumbnail size'),
            subtitle: Text('$_thumbnailSize px wide previews'),
            trailing: DropdownButton<int>(
              value: _thumbnailSize,
              underline: const SizedBox.shrink(),
              items: const [
                DropdownMenuItem(value: 256, child: Text('256')),
                DropdownMenuItem(value: 320, child: Text('320')),
                DropdownMenuItem(value: 512, child: Text('512')),
              ],
              onChanged: (value) {
                if (value == null) return;
                setState(() => _thumbnailSize = value);
                _saveInt('thumbnail_size', value);
              },
            ),
          ),
          const _SectionHeader('Cloud (optional)'),
          SwitchListTile(
            title: const Text('Cloud OCR fallback'),
            subtitle: const Text(
              'Off by default. Uses your own configured endpoint only — '
              'photos are never uploaded without it.',
            ),
            value: _cloudOcrEnabled,
            onChanged: (value) {
              setState(() => _cloudOcrEnabled = value);
              _saveBool('cloud_ocr_enabled', value);
            },
          ),
          const _SectionHeader('About'),
          FutureBuilder<PackageInfo>(
            future: _packageInfo,
            builder: (context, snapshot) {
              final info = snapshot.data;
              return ListTile(
                leading: const Icon(Icons.search),
                title: Text(info?.appName ?? 'SnapFind Mobile'),
                subtitle: Text(
                  info == null
                      ? 'PhotoText Search'
                      : 'Version ${info.version} (${info.buildNumber})\n'
                            'Local-first OCR search. Photos and recognised '
                            'text stay on this device unless you explicitly '
                            'enable a cloud feature.',
                ),
                isThreeLine: true,
              );
            },
          ),
          const SizedBox(height: 24),
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader(this.title);
  final String title;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
      child: Text(
        title.toUpperCase(),
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.6,
          color: Theme.of(context).colorScheme.primary,
        ),
      ),
    );
  }
}
