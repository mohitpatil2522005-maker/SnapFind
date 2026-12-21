enum SearchMode { all, text, filename }

extension SearchModeX on SearchMode {
  String get id => name;

  String get label => switch (this) {
    SearchMode.all => 'Everything',
    SearchMode.text => 'Written text',
    SearchMode.filename => 'File name',
  };

  static SearchMode fromId(String id) {
    for (final mode in SearchMode.values) {
      if (mode.id == id) return mode;
    }
    return SearchMode.all;
  }
}

class SearchFilters {
  const SearchFilters({this.folder, this.after, this.before});

  final String? folder;

  /// Inclusive lower bound, epoch milliseconds.
  final int? after;

  /// Inclusive upper bound, epoch milliseconds.
  final int? before;

  bool get hasAny => folder != null || after != null || before != null;

  int get activeCount =>
      (folder != null ? 1 : 0) + (after != null || before != null ? 1 : 0);

  SearchFilters copyWith({
    String? folder,
    int? after,
    int? before,
    bool clearFolder = false,
    bool clearDates = false,
  }) => SearchFilters(
    folder: clearFolder ? null : (folder ?? this.folder),
    after: clearDates ? null : (after ?? this.after),
    before: clearDates ? null : (before ?? this.before),
  );

  @override
  bool operator ==(Object other) =>
      other is SearchFilters &&
      other.folder == folder &&
      other.after == after &&
      other.before == before;

  @override
  int get hashCode => Object.hash(folder, after, before);
}
