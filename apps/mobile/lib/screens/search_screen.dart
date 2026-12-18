import 'dart:async';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api.dart';
import '../main.dart';
import '../stores.dart';
import '../widgets.dart';
import 'home_screen.dart' show openBook;

/// Search Google Books and Open Library together, with every result's highest rating and its source.
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key});

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  static const _recentKey = 'search:recent';
  final _query = TextEditingController();
  final _focus = FocusNode();
  Timer? _debounce;
  String _asked = '';
  SearchResult? _result;
  Object? _error;
  bool _searching = false;
  int _generation = 0;
  List<String> _recent = [];

  @override
  void initState() {
    super.initState();
    _focus.addListener(() => setState(() {}));
    _query.addListener(_typed);
    SharedPreferences.getInstance().then((prefs) {
      if (mounted) setState(() => _recent = prefs.getStringList(_recentKey) ?? []);
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _query.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _typed() {
    setState(() {});
    _debounce?.cancel();
    final q = _query.text.trim();
    if (q.length < 3 || q == _asked) return;
    // Searches by itself once typing pauses.
    _debounce = Timer(const Duration(milliseconds: 650), () => _search(remember: false));
  }

  Future<void> _search({bool remember = true}) async {
    final query = _query.text.trim();
    if (query.isEmpty) return;
    _debounce?.cancel();
    final generation = ++_generation;
    setState(() {
      _asked = query;
      _searching = true;
      _error = null;
    });
    if (remember) unawaited(_remember(query));
    try {
      final result = await AppScope.of(context).session.api!.search(query);
      if (!mounted || generation != _generation) return;
      setState(() {
        _result = result;
        _searching = false;
      });
    } catch (error) {
      if (!mounted || generation != _generation) return;
      if (error is ApiException && error.signedOut) reportError(context, error);
      setState(() {
        _error = error;
        _searching = false;
      });
    }
  }

  Future<void> _remember(String query) async {
    final recent = [query, ..._recent.where((r) => r.toLowerCase() != query.toLowerCase())].take(8).toList();
    setState(() => _recent = recent);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList(_recentKey, recent);
  }

  void _clear() {
    _query.clear();
    setState(() {
      _result = null;
      _error = null;
      _asked = '';
      _searching = false;
      _generation++;
    });
    _focus.requestFocus();
  }

  void _pick(String text) {
    _query.text = text;
    _query.selection = TextSelection.collapsed(offset: text.length);
    FocusScope.of(context).unfocus();
    _search();
  }

  List<String> _suggestions(ShelfStore shelf) {
    if (_recent.isNotEmpty) return _recent;
    final authors = <String>[];
    for (final b in shelf.books ?? const <ShelfBook>[]) {
      final a = b.book.authors.firstOrNull;
      if (a != null && !authors.contains(a)) authors.add(a);
      if (authors.length >= 6) break;
    }
    return authors.isEmpty ? const ['The Alchemist', 'Stephen King', 'Fantasy', 'Mythology'] : authors;
  }

  @override
  Widget build(BuildContext context) {
    final stores = Stores.of(context);
    final focused = _focus.hasFocus;
    return SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: stores.shelf,
        builder: (context, _) {
          final result = _result;
          final suggestions = _suggestions(stores.shelf);
          return ListView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.paddingOf(context).bottom + 16),
            children: [
              Rise(
                child: Semantics(
                  header: true,
                  child: Text('Search', style: display(32, color: Dn.text)),
                ),
              ),
              const SizedBox(height: 4),
              Rise(
                index: 1,
                child: Text('Reviews and ratings from every source, in one place.', style: sans(14, color: Dn.text2)),
              ),
              const SizedBox(height: 16),
              Rise(
                index: 2,
                child: AnimatedContainer(
                  duration: motion(context, 250),
                  height: 52,
                  padding: const EdgeInsets.only(left: 16, right: 4),
                  decoration: BoxDecoration(
                    color: Dn.ink2,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: focused ? Dn.gold : Dn.line, width: focused ? 1.5 : 1),
                  ),
                  child: Row(
                    children: [
                      const BkIcon(BkIcons.search, size: 20, color: Dn.gold),
                      const SizedBox(width: 10),
                      Expanded(
                        child: TextField(
                          controller: _query,
                          focusNode: _focus,
                          textInputAction: TextInputAction.search,
                          autocorrect: false,
                          onSubmitted: (_) => _search(),
                          style: sans(16, color: Dn.text),
                          decoration: InputDecoration(
                            hintText: 'Title, author or ISBN',
                            hintStyle: sans(16, color: Dn.text3),
                            filled: false,
                            border: InputBorder.none,
                            enabledBorder: InputBorder.none,
                            focusedBorder: InputBorder.none,
                            contentPadding: EdgeInsets.zero,
                            isCollapsed: true,
                          ),
                        ),
                      ),
                      if (_query.text.isNotEmpty) RoundButton(BkIcons.x, label: 'Clear search', iconSize: 18, onTap: _clear),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Rise(
                index: 3,
                child: SizedBox(
                  height: 48,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    clipBehavior: Clip.none,
                    itemCount: suggestions.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 8),
                    itemBuilder: (context, i) => Press(
                      onTap: () => _pick(suggestions[i]),
                      label: 'Search for ${suggestions[i]}',
                      excludeChildSemantics: true,
                      radius: 999,
                      child: SizedBox(
                        height: 48,
                        child: Center(
                          child: Container(
                            height: 38,
                            padding: const EdgeInsets.symmetric(horizontal: 14),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(color: Dn.ink3, borderRadius: BorderRadius.circular(999)),
                            child: Text(
                              suggestions[i],
                              style: sans(13, weight: FontWeight.w600, color: Dn.text2),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 22),
              if (_searching) ...[
                const Eyebrow('Searching Google Books and Open Library'),
                for (var i = 0; i < 5; i++) _SkeletonRow(index: i),
              ] else if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 16),
                  child: Problem(message: '$_error', onRetry: _search),
                )
              else if (result == null)
                const EmptyNote(
                  'Find your next book',
                  message: 'Type a title, an author or an ISBN. Each result shows its highest rating and where it comes from.',
                )
              else ...[
                Eyebrow(result.books.isEmpty ? 'No books found' : '${plural(result.books.length, 'result')} for “$_asked”'),
                for (final notice in result.notices)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(notice, style: sans(12, color: Dn.text3, height: 1.4)),
                  ),
                if (result.books.isEmpty) EmptyNote('Nothing matches “$_asked”', message: 'Try a shorter word, or an author’s surname.'),
                for (final (i, book) in result.books.indexed)
                  Rise(
                    key: ValueKey('${_generation}_${book.id}'),
                    index: i,
                    child: _ResultRow(book: book, status: stores.shelf.statusOf(book.id), first: i == 0),
                  ),
              ],
            ],
          );
        },
      ),
    );
  }
}

class _SkeletonRow extends StatelessWidget {
  const _SkeletonRow({required this.index});
  final int index;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(vertical: 12),
    decoration: const BoxDecoration(
      border: Border(bottom: BorderSide(color: Dn.line)),
    ),
    child: Row(
      children: [
        const Skeleton(width: 48, height: 72, radius: 6),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Skeleton(height: 14, widthFactor: [0.7, 0.55, 0.8, 0.6, 0.66][index % 5]),
              const SizedBox(height: 8),
              Skeleton(height: 11, widthFactor: [0.4, 0.5, 0.35, 0.45, 0.3][index % 5]),
              const SizedBox(height: 8),
              const Skeleton(height: 11, widthFactor: 0.3),
            ],
          ),
        ),
      ],
    ),
  );
}

/// A search result: cover, title, author and year, then the highest rating and its source (or the shelf it is on).
class _ResultRow extends StatelessWidget {
  const _ResultRow({required this.book, required this.status, required this.first});
  final Book book;
  final String? status;
  final bool first;

  @override
  Widget build(BuildContext context) {
    final best = book.best;
    final tag = 'search-${book.id}';
    return Press(
      onTap: () => openBook(context, book, heroTag: tag),
      label: [
        book.title,
        book.authorLine,
        ?book.year,
        if (best != null) 'rated ${ratingText(best.average)} on ${best.name}',
        if (status != null) shelfNames[status]!,
        if (book.freeEdition) 'free edition',
      ].join(', '),
      excludeChildSemantics: true,
      radius: 12,
      scale: 0.98,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: const BoxDecoration(
          border: Border(bottom: BorderSide(color: Dn.line)),
        ),
        child: Row(
          children: [
            BookCover.of(book, width: 48, heroTag: tag),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    book.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: display(17, color: Dn.text, height: 1.2),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    [book.authorLine, ?book.year].join(' · '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: sans(13, color: Dn.text2),
                  ),
                  const SizedBox(height: 5),
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      if (best != null)
                        RatingLine(best, showCount: false)
                      else
                        Text(
                          status == null ? 'No ratings yet' : shelfNames[status]!,
                          style: sans(12, weight: FontWeight.w700, color: Dn.text3),
                        ),
                      if (best != null && best.few) Text('(few ratings)', style: sans(12, color: Dn.text3)),
                      if (best != null && status != null) Tag(shelfNames[status]!, background: Dn.ink2),
                      if (book.freeEdition) const Tag('Free edition', background: Dn.gold, color: Dn.goldInk),
                    ],
                  ),
                ],
              ),
            ),
            const BkIcon(BkIcons.forward, size: 18, color: Dn.text3),
          ],
        ),
      ),
    );
  }
}
