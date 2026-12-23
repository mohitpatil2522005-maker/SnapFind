import 'package:flutter/material.dart';

import '../theme/snap_tokens.dart';
import '../widgets/settings_widgets.dart';
import 'groups_screen.dart';
import 'library_screen.dart';
import 'search_screen.dart';
import 'settings_screen.dart';

/// Root shell with the four mobile tabs: Library, Search, Groups, Settings.
///
/// Tabs stay alive in an [IndexedStack] so search text, scroll position and
/// settings scroll state survive switching. The Settings tab is rendered with
/// the neutral charcoal settings palette while the other tabs use the library
/// midnight-navy palette.
class RootShell extends StatefulWidget {
  const RootShell({super.key});

  @override
  State<RootShell> createState() => _RootShellState();
}

class _RootShellState extends State<RootShell> {
  int _index = 0;

  void _select(int index) {
    if (_index == index) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _index = index);
  }

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    final tokens = _index == 3
        ? SnapColors.settings(brightness)
        : SnapColors.library(brightness);

    return Scaffold(
      backgroundColor: tokens.canvas,
      body: IndexedStack(
        index: _index,
        children: [
          const LibraryScreen(),
          SearchScreen(onOpenLibrary: () => _select(0)),
          GroupsScreen(onOpenLibrary: () => _select(0)),
          const SettingsSurface(child: SettingsScreen()),
        ],
      ),
      bottomNavigationBar: _SnapBottomNav(
        currentIndex: _index,
        tokens: tokens,
        onTap: _select,
      ),
    );
  }
}

class _SnapBottomNav extends StatelessWidget {
  const _SnapBottomNav({
    required this.currentIndex,
    required this.tokens,
    required this.onTap,
  });

  final int currentIndex;
  final SnapColors tokens;
  final ValueChanged<int> onTap;

  static const _tabs = <({String label, IconData icon, IconData activeIcon})>[
    (
      label: 'Library',
      icon: Icons.photo_library_outlined,
      activeIcon: Icons.photo_library,
    ),
    (label: 'Search', icon: Icons.search_outlined, activeIcon: Icons.search),
    (
      label: 'Groups',
      icon: Icons.auto_awesome_mosaic_outlined,
      activeIcon: Icons.auto_awesome_mosaic,
    ),
    (
      label: 'Settings',
      icon: Icons.settings_outlined,
      activeIcon: Icons.settings,
    ),
  ];

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tokens.canvas,
        border: Border(top: BorderSide(color: tokens.border)),
      ),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 64,
          child: Row(
            children: [
              for (var i = 0; i < _tabs.length; i++)
                Expanded(
                  child: _NavItem(
                    tab: _tabs[i],
                    selected: currentIndex == i,
                    tokens: tokens,
                    onTap: () => onTap(i),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.tab,
    required this.selected,
    required this.tokens,
    required this.onTap,
  });

  final ({String label, IconData icon, IconData activeIcon}) tab;
  final bool selected;
  final SnapColors tokens;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? tokens.accent : tokens.muted;
    return Semantics(
      button: true,
      selected: selected,
      label: tab.label,
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 44, minWidth: 44),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              AnimatedContainer(
                duration: const Duration(milliseconds: 150),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 3,
                ),
                decoration: BoxDecoration(
                  color: selected ? tokens.accentSoft : Colors.transparent,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Icon(
                  selected ? tab.activeIcon : tab.icon,
                  size: 22,
                  color: color,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                tab.label,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                  color: color,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
