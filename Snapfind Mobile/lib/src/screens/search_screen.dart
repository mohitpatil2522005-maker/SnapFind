import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/image_record.dart';
import '../models/search_filters.dart';
import '../models/tag.dart';
import '../state/library_provider.dart';
import '../state/search_provider.dart';
import '../theme/snap_tokens.dart';
import '../widgets/image_card.dart';
import '../widgets/search_filter_sheet.dart';
import 'image_detail_screen.dart';

/// Search tab: debounced full-text search, mode chips, filters, saved searches
/// and highlighted result snippets.
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key, this.onOpenLibrary});

  /// Switches the root shell to the Library tab (used by the empty state).
  final VoidCallback? onOpenLibrary;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final TextEditingController _controller = TextEditingController();
  String _lastSyncedQuery = '';
  bool _readyRequested = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_readyRequested) return;
    _readyRequested = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      context.read<SearchProvider>().ensureReady();
    });
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _syncController(SearchProvider search) {
    if (search.query == _lastSyncedQuery) return;
    _lastSyncedQuery = search.query;
    if (_controller.text != search.query) {
      _controller.value = TextEditingValue(
        text: search.query,
        selection: TextSelection.collapsed(offset: search.query.length),
      );
    }
  }

  void _onChanged(String value) {
    _lastSyncedQuery = value;
    context.read<SearchProvider>().setQuery(value);
  }

  void _clearQuery() {
    _lastSyncedQuery = '';
    _controller.clear();
    context.read<SearchProvider>().clearQuery();
  }

  void _openImage(ImageRecord image, List<String> terms) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ImageDetailScreen(image: image, highlightTerms: terms),
      ),
    );
  }

  Future<void> _openFilters() async {
    final search = context.read<SearchProvider>();
    final library = context.read<LibraryProvider>();
    final result = await showModalBottomSheet<SearchFilters>(
      context: context,
      isScrollControlled: true,
      builder: (_) => SearchFilterSheet(
        initial: search.filters,
        folders: library.folders
            .map((folder) => folder.name)
            .where((name) => name.isNotEmpty)
            .toList(),
      ),
    );
    if (result == null || !mounted) return;
    await search.setFilters(result);
  }

  Future<void> _saveSearch() async {
    final search = context.read<SearchProvider>();
    final controller = TextEditingController();
    final suggestion = search.query.trim().isNotEmpty
        ? search.query.trim()
        : search.filters.folder ?? 'Saved search';
    controller.text = suggestion.length > 48
        ? suggestion.substring(0, 48)
        : suggestion;
    controller.selection = TextSelection(
      baseOffset: 0,
      extentOffset: controller.text.length,
    );

    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Save search'),
        content: TextField(
          controller: controller,
          autofocus: true,
          maxLength: 64,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(
            labelText: 'Name',
            hintText: 'e.g. Receipts',
          ),
          onSubmitted: (value) => Navigator.of(ctx).pop(value),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          ValueListenableBuilder<TextEditingValue>(
            valueListenable: controller,
            builder: (_, value, _) => FilledButton(
              onPressed: value.text.trim().isEmpty
                  ? null
                  : () => Navigator.of(ctx).pop(value.text),
              child: const Text('Save'),
            ),
          ),
        ],
      ),
    );
    controller.dispose();
    if (name == null || name.trim().isEmpty || !mounted) return;
    await search.saveCurrent(name);
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text('Saved search “${name.trim()}”')));
  }

  Future<void> _applySaved(SmartCollection collection) async {
    await context.read<SearchProvider>().applySaved(collection);
  }

  Future<void> _deleteSaved(SmartCollection collection) async {
    await context.read<SearchProvider>().deleteSaved(collection.id);
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text('Removed “${collection.name}”')));
  }

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    final search = context.watch<SearchProvider>();
    final library = context.watch<LibraryProvider>();
    _syncController(search);

    return Scaffold(
      backgroundColor: c.canvas,
      appBar: AppBar(
        toolbarHeight: 68,
        titleSpacing: 16,
        title: Text(
          'Search',
          style: TextStyle(
            fontSize: 22,
            fontWeight: FontWeight.w700,
            color: c.text,
          ),
        ),
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
            child: TextField(
              controller: _controller,
              textInputAction: TextInputAction.search,
              onChanged: _onChanged,
              onSubmitted: (_) => search.submit(),
              decoration: InputDecoration(
                hintText: 'Search text, file names, folders…',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: search.query.isEmpty
                    ? null
                    : IconButton(
                        tooltip: 'Clear search',
                        icon: const Icon(Icons.close),
                        onPressed: _clearQuery,
                      ),
              ),
            ),
          ),
          const SizedBox(height: 10),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(
              children: [
                Expanded(
                  child: SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        for (final mode in SearchMode.values)
                          Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: ChoiceChip(
                              label: Text(mode.label),
                              selected: search.mode == mode,
                              showCheckmark: false,
                              onSelected: (_) => search.setMode(mode),
                              selectedColor: c.accent,
                              backgroundColor: c.surface2,
                              side: BorderSide(
                                color: search.mode == mode
                                    ? c.accent
                                    : c.border,
                              ),
                              labelStyle: TextStyle(
                                fontSize: 13,
                                fontWeight: search.mode == mode
                                    ? FontWeight.w600
                                    : FontWeight.w500,
                                color: search.mode == mode
                                    ? c.onAccent
                                    : c.textSecondary,
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                _FilterButton(
                  activeCount: search.filters.activeCount,
                  onTap: _openFilters,
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: Text(
              'Tip: “a phrase”, in:folder, after:2026-01, before:2026-12',
              style: TextStyle(fontSize: 12, color: c.muted),
            ),
          ),
          const SizedBox(height: 6),
          SizedBox(
            height: 2,
            child: search.isSearching
                ? LinearProgressIndicator(
                    minHeight: 2,
                    color: c.accent,
                    backgroundColor: Colors.transparent,
                  )
                : null,
          ),
          if (search.saved.isNotEmpty) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
              child: Text(
                'SAVED SEARCHES',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  letterSpacing: 0.9,
                  color: c.muted,
                ),
              ),
            ),
            SizedBox(
              height: 48,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 2,
                ),
                itemCount: search.saved.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (context, index) {
                  final saved = search.saved[index];
                  return InputChip(
                    avatar: Icon(
                      Icons.bookmark_outline,
                      size: 16,
                      color: c.accent,
                    ),
                    label: Text(saved.name),
                    onPressed: () => _applySaved(saved),
                    onDeleted: () => _deleteSaved(saved),
                    deleteIcon: Icon(Icons.close, size: 16, color: c.muted),
                    deleteButtonTooltipMessage: 'Remove ${saved.name}',
                    backgroundColor: c.surface2,
                    side: BorderSide(color: c.border),
                    labelStyle: TextStyle(fontSize: 13, color: c.textSecondary),
                  );
                },
              ),
            ),
          ],
          Expanded(child: _buildResults(context, c, search, library)),
        ],
      ),
    );
  }

  Widget _buildResults(
    BuildContext context,
    SnapColors c,
    SearchProvider search,
    LibraryProvider library,
  ) {
    if (!library.hasImages) {
      if (library.isInitializing) {
        return const Center(child: CircularProgressIndicator());
      }
      return Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 80,
                height: 80,
                decoration: BoxDecoration(
                  color: c.surface2,
                  borderRadius: BorderRadius.circular(22),
                  border: Border.all(color: c.border),
                ),
                child: Icon(Icons.search, size: 38, color: c.accent),
              ),
              const SizedBox(height: 18),
              Text(
                'Nothing to search yet',
                style: TextStyle(
                  fontSize: 19,
                  fontWeight: FontWeight.w700,
                  color: c.text,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Import photos in the Library tab, then find them by the text '
                'inside them.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 14, height: 1.45, color: c.muted),
              ),
              if (widget.onOpenLibrary != null) ...[
                const SizedBox(height: 20),
                FilledButton.icon(
                  onPressed: widget.onOpenLibrary,
                  icon: const Icon(Icons.photo_library_outlined),
                  label: const Text('Open Library'),
                ),
              ],
            ],
          ),
        ),
      );
    }

    if (search.error != null && !search.hasResults) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.error_outline, size: 44, color: c.danger),
              const SizedBox(height: 12),
              Text(
                search.error!,
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 14, color: c.textSecondary),
              ),
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: search.submit,
                icon: const Icon(Icons.refresh),
                label: const Text('Try again'),
              ),
            ],
          ),
        ),
      );
    }

    if (search.results.isEmpty) {
      if (search.isSearching || (!search.hasActiveQuery && library.hasImages)) {
        return const Center(child: CircularProgressIndicator());
      }
      return Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 80,
                height: 80,
                decoration: BoxDecoration(
                  color: c.surface2,
                  borderRadius: BorderRadius.circular(22),
                  border: Border.all(color: c.border),
                ),
                child: Icon(Icons.search_off, size: 38, color: c.muted),
              ),
              const SizedBox(height: 18),
              Text(
                'No matching photos',
                style: TextStyle(
                  fontSize: 19,
                  fontWeight: FontWeight.w700,
                  color: c.text,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Try a different word, another search mode, or clear the '
                'active filters.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 14, height: 1.45, color: c.muted),
              ),
              const SizedBox(height: 16),
              Wrap(
                alignment: WrapAlignment.center,
                spacing: 10,
                runSpacing: 8,
                children: [
                  if (search.filters.hasAny)
                    OutlinedButton(
                      onPressed: search.clearFilters,
                      child: const Text('Clear filters'),
                    ),
                  if (search.mode != SearchMode.all)
                    OutlinedButton(
                      onPressed: () => search.setMode(SearchMode.all),
                      child: const Text('Search everything'),
                    ),
                ],
              ),
            ],
          ),
        ),
      );
    }

    final terms = search.highlightTerms;
    final countLabel = search.hasActiveQuery
        ? '${search.results.length} '
              'result${search.results.length == 1 ? '' : 's'}'
        : '${search.results.length} '
              'photo${search.results.length == 1 ? '' : 's'}';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 8, 0),
          child: Row(
            children: [
              Text(
                countLabel,
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                  color: c.muted,
                ),
              ),
              const Spacer(),
              if (search.hasActiveQuery)
                TextButton.icon(
                  onPressed: _saveSearch,
                  icon: const Icon(Icons.bookmark_add_outlined, size: 18),
                  label: const Text('Save search'),
                ),
            ],
          ),
        ),
        Expanded(
          child: GridView.builder(
            padding: const EdgeInsets.fromLTRB(16, 2, 16, 24),
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2,
              mainAxisSpacing: 12,
              crossAxisSpacing: 12,
              childAspectRatio: 0.76,
            ),
            itemCount: search.results.length,
            itemBuilder: (context, index) {
              final image = search.results[index];
              return ImageCard(
                image: image,
                searchTerms: terms,
                onTap: () => _openImage(image, terms),
              );
            },
          ),
        ),
      ],
    );
  }
}

class _FilterButton extends StatelessWidget {
  const _FilterButton({required this.activeCount, required this.onTap});

  final int activeCount;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Semantics(
      button: true,
      label: activeCount > 0 ? 'Filters, $activeCount active' : 'Filters',
      child: Tooltip(
        message: 'Filters',
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(10),
          child: Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: activeCount > 0 ? c.accentSoft : c.surface2,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: activeCount > 0 ? c.accent : c.border),
            ),
            child: Stack(
              alignment: Alignment.center,
              children: [
                Icon(
                  Icons.tune,
                  size: 20,
                  color: activeCount > 0 ? c.accent : c.textSecondary,
                ),
                if (activeCount > 0)
                  Positioned(
                    top: 5,
                    right: 5,
                    child: Container(
                      constraints: const BoxConstraints(
                        minWidth: 16,
                        minHeight: 16,
                      ),
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: c.accent,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        '$activeCount',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: c.onAccent,
                          height: 1.1,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
