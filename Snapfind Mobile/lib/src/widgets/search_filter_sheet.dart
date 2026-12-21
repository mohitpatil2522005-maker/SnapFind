import 'package:flutter/material.dart';

import '../models/search_filters.dart';
import '../theme/snap_tokens.dart';

/// Bottom sheet for folder and date filters. Pops with the chosen
/// [SearchFilters] on Apply, or `null` when dismissed.
class SearchFilterSheet extends StatefulWidget {
  const SearchFilterSheet({
    super.key,
    required this.initial,
    required this.folders,
  });

  final SearchFilters initial;
  final List<String> folders;

  @override
  State<SearchFilterSheet> createState() => _SearchFilterSheetState();
}

enum _DatePreset { any, today, week, month, year }

class _SearchFilterSheetState extends State<SearchFilterSheet> {
  String? _folder;
  _DatePreset _datePreset = _DatePreset.any;
  late DateTime _referenceNow;

  @override
  void initState() {
    super.initState();
    _folder = widget.initial.folder;
    _datePreset = _detectPreset(widget.initial.after);
  }

  _DatePreset _detectPreset(int? afterMs) {
    if (afterMs == null) return _DatePreset.any;
    final now = DateTime.now();
    final age = now.difference(DateTime.fromMillisecondsSinceEpoch(afterMs));
    if (age.isNegative || age.inHours < 20 && _sameDay(DateTime.fromMillisecondsSinceEpoch(afterMs), now)) {
      return _DatePreset.today;
    }
    if (age.inDays < 7) return _DatePreset.week;
    if (age.inDays < 30) return _DatePreset.month;
    final start = DateTime.fromMillisecondsSinceEpoch(afterMs);
    if (start.year == now.year && start.month == 1 && start.day == 1) {
      return _DatePreset.year;
    }
    return _DatePreset.any;
  }

  bool _sameDay(DateTime a, DateTime b) =>
      a.year == b.year && a.month == b.month && a.day == b.day;

  int? _afterFor(_DatePreset preset) {
    final now = _referenceNow;
    return switch (preset) {
      _DatePreset.any => null,
      _DatePreset.today =>
        DateTime(now.year, now.month, now.day).millisecondsSinceEpoch,
      _DatePreset.week => now
          .subtract(const Duration(days: 7))
          .millisecondsSinceEpoch,
      _DatePreset.month => now
          .subtract(const Duration(days: 30))
          .millisecondsSinceEpoch,
      _DatePreset.year => DateTime(now.year, 1, 1).millisecondsSinceEpoch,
    };
  }

  void _apply() {
    Navigator.of(context).pop(
      SearchFilters(
        folder: _folder,
        after: _afterFor(_datePreset),
      ),
    );
  }

  void _clearAll() {
    setState(() {
      _folder = null;
      _datePreset = _DatePreset.any;
    });
  }

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    _referenceNow = DateTime.now();
    final folders = widget.folders.where((f) => f.trim().isNotEmpty).toList();
    final canClear = _folder != null || _datePreset != _DatePreset.any;

    return SafeArea(
      top: false,
      child: Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Filters',
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w700,
                        color: c.text,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: canClear ? _clearAll : null,
                    child: const Text('Clear all'),
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                'Folder',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  letterSpacing: 0.9,
                  color: c.muted,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 4,
                children: [
                  _FilterChip(
                    label: 'All folders',
                    selected: _folder == null,
                    onTap: () => setState(() => _folder = null),
                  ),
                  for (final folder in folders)
                    _FilterChip(
                      label: folder,
                      selected: _folder == folder,
                      onTap: () => setState(() => _folder = folder),
                    ),
                ],
              ),
              if (folders.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    'Folders appear here after you import photos.',
                    style: TextStyle(fontSize: 12, color: c.muted),
                  ),
                ),
              const SizedBox(height: 18),
              Text(
                'DATE',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  letterSpacing: 0.9,
                  color: c.muted,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 4,
                children: [
                  for (final preset in _DatePreset.values)
                    _FilterChip(
                      label: _presetLabel(preset),
                      selected: _datePreset == preset,
                      onTap: () => setState(() => _datePreset = preset),
                    ),
                ],
              ),
              const SizedBox(height: 20),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => Navigator.of(context).pop(),
                      child: const Text('Cancel'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FilledButton(
                      onPressed: _apply,
                      child: const Text('Apply filters'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  String _presetLabel(_DatePreset preset) => switch (preset) {
    _DatePreset.any => 'Any time',
    _DatePreset.today => 'Today',
    _DatePreset.week => 'Last 7 days',
    _DatePreset.month => 'Last 30 days',
    _DatePreset.year => 'This year',
  };
}

class _FilterChip extends StatelessWidget {
  const _FilterChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return ChoiceChip(
      label: Text(label),
      selected: selected,
      onSelected: (_) => onTap(),
      showCheckmark: false,
      selectedColor: c.accent,
      backgroundColor: c.surface2,
      side: BorderSide(color: selected ? c.accent : c.border),
      labelStyle: TextStyle(
        fontSize: 13,
        fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
        color: selected ? c.onAccent : c.textSecondary,
      ),
    );
  }
}
