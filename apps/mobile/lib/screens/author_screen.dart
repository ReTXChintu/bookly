import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../main.dart';
import '../widgets.dart';
import 'book_screen.dart';

/// An author: photo, a short biography, and their books, the most read or the highest rated first.
class AuthorScreen extends StatefulWidget {
  /// [nameOrKey] is the author's name as a book gives it, or an Open Library author key;
  /// [bookId] is the book it came from, so the server picks the right author of that name.
  const AuthorScreen({super.key, required this.nameOrKey, this.bookId});
  final String nameOrKey;
  final String? bookId;

  @override
  State<AuthorScreen> createState() => _AuthorScreenState();
}

class _AuthorScreenState extends State<AuthorScreen> {
  AuthorPage? _page;
  String? _loadError;
  String _sort = 'readers';
  bool _sorting = false;
  bool _wholeBio = false;

  Api get _api => AppScope.of(context).session.api!;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_page == null && _loadError == null) _load();
  }

  Future<void> _load() async {
    setState(() => _loadError = null);
    try {
      final page = await _api.author(_page?.key ?? widget.nameOrKey, bookId: widget.bookId, sort: _sort);
      if (mounted) setState(() => _page = page);
    } catch (error) {
      if (!mounted) return;
      if (error is ApiException && error.signedOut) {
        reportError(context, error);
        Navigator.of(context).pop();
      } else {
        setState(() => _loadError = '$error');
      }
    }
  }

  Future<void> _sortBy(String sort) async {
    if (sort == _sort) return;
    setState(() {
      _sort = sort;
      _sorting = true;
    });
    try {
      final page = await _api.author(_page?.key ?? widget.nameOrKey, bookId: widget.bookId, sort: sort);
      if (mounted) setState(() => _page = page);
    } catch (error) {
      if (mounted) reportError(context, error);
    } finally {
      if (mounted) setState(() => _sorting = false);
    }
  }

  Future<void> _openBook(Book book, String tag) async {
    await Navigator.of(context).push(pageRoute(context, BookScreen(bookId: book.id, initial: book, heroTag: tag)));
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    final top = MediaQuery.paddingOf(context).top;
    return Scaffold(
      backgroundColor: Dn.ink0,
      body: Stack(
        children: [
          Positioned.fill(
            child: page == null
                ? (_loadError == null ? const Center(child: Spinner()) : Problem(message: _loadError!, onRetry: _load))
                : RefreshIndicator(onRefresh: _load, color: Dn.gold, backgroundColor: Dn.ink2, edgeOffset: top + 56, child: _content(page, top)),
          ),
          Positioned(
            left: 8,
            top: top + 4,
            child: RoundButton(BkIcons.back, label: 'Back', color: Dn.text, background: const Color(0xB3121422), onTap: () => Navigator.of(context).maybePop()),
          ),
        ],
      ),
    );
  }

  Widget _content(AuthorPage page, double top) {
    final bio = page.bio?.trim();
    final longBio = bio != null && bio.length > 280;
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: EdgeInsets.fromLTRB(16, top + 60, 16, MediaQuery.paddingOf(context).bottom + 24),
      children: [
        Rise(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  const Positioned(left: -30, top: -30, width: 172, height: 200, child: Glow(color: Dn.gold, opacity: 0.25, breathe: true)),
                  _Photo(page),
                ],
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Eyebrow('Author', color: Dn.gold),
                    const SizedBox(height: 6),
                    Semantics(
                      header: true,
                      child: Text(page.name, style: display(28, color: Dn.text, height: 1.1)),
                    ),
                    if (page.years != null) ...[const SizedBox(height: 6), Text(page.years!, style: sans(15, color: Dn.text2))],
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        Tag(plural(page.works.length, 'book')),
                        if (page.onShelves > 0) Tag('${page.onShelves} on your shelves', background: Dn.goldSoft, color: Dn.gold),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (bio != null && bio.isNotEmpty) ...[
          const SizedBox(height: 24),
          Rise(
            index: 1,
            child: AnimatedSize(
              duration: motion(context, 380),
              curve: easeOut,
              alignment: Alignment.topCenter,
              child: Text(
                bio,
                maxLines: longBio && !_wholeBio ? 6 : null,
                overflow: longBio && !_wholeBio ? TextOverflow.fade : null,
                style: serif(16, color: Dn.prose, height: 1.65),
              ),
            ),
          ),
          if (longBio)
            Align(
              alignment: Alignment.centerLeft,
              child: Press(
                onTap: () => setState(() => _wholeBio = !_wholeBio),
                radius: 10,
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 2),
                  child: Text(
                    _wholeBio ? 'Show less' : 'Read more',
                    style: sans(14, weight: FontWeight.w700, color: Dn.gold),
                  ),
                ),
              ),
            ),
          if (page.bioSourceUrl != null)
            Press(
              onTap: () => launchUrl(Uri.parse(page.bioSourceUrl!), mode: LaunchMode.externalApplication),
              label: 'Open the source of this biography',
              excludeChildSemantics: true,
              radius: 10,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Text(
                  'From ${page.bioSourceName ?? 'the web'}${page.bioSourceName == 'Wikipedia' ? ', under the CC BY-SA licence' : ''}. Tap to open it.',
                  style: sans(12, color: Dn.text3, height: 1.4),
                ),
              ),
            ),
        ],
        const SizedBox(height: 28),
        const SectionTitle('Books'),
        const SizedBox(height: 6),
        Text(
          _sort == 'rating'
              ? 'Highest rated on Open Library first; books with only a few ratings come last.'
              : 'The ones most Open Library readers have shelved first. English editions only.',
          style: sans(13, color: Dn.text3, height: 1.45),
        ),
        const SizedBox(height: 12),
        _SortSwitch(sort: _sort, onSort: _sortBy),
        const SizedBox(height: 6),
        if (_sorting)
          const Padding(
            padding: EdgeInsets.all(24),
            child: Center(child: Spinner()),
          )
        else if (page.works.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 16),
            child: Text('Open Library lists no books with English editions for this author.', style: sans(14, color: Dn.text2, height: 1.45)),
          )
        else
          for (final (i, work) in page.works.indexed)
            Rise(
              key: ValueKey('$_sort-${work.book.id}'),
              index: i,
              child: _WorkRow(work: work, onTap: () => _openBook(work.book, 'author-${work.book.id}')),
            ),
      ],
    );
  }
}

class _SortSwitch extends StatelessWidget {
  const _SortSwitch({required this.sort, required this.onSort});
  final String sort;
  final ValueChanged<String> onSort;

  @override
  Widget build(BuildContext context) => Container(
    height: 48,
    padding: const EdgeInsets.all(3),
    decoration: BoxDecoration(
      color: Dn.ink2,
      borderRadius: BorderRadius.circular(999),
      border: Border.all(color: Dn.line),
    ),
    child: LayoutBuilder(
      builder: (context, box) => Stack(
        children: [
          AnimatedAlign(
            duration: motion(context, 350),
            curve: const Cubic(0.3, 1.25, 0.5, 1),
            alignment: sort == 'readers' ? Alignment.centerLeft : Alignment.centerRight,
            child: Container(
              width: box.maxWidth / 2,
              decoration: BoxDecoration(color: Dn.gold, borderRadius: BorderRadius.circular(999)),
            ),
          ),
          Row(
            children: [
              for (final (value, label) in [('readers', 'Most read'), ('rating', 'Highest rated')])
                Expanded(
                  child: Semantics(
                    selected: sort == value,
                    child: Press(
                      onTap: () => onSort(value),
                      label: label,
                      excludeChildSemantics: true,
                      radius: 999,
                      child: Center(
                        child: Text(
                          label,
                          style: sans(14, weight: FontWeight.w700, color: sort == value ? Dn.goldInk : Dn.text2),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    ),
  );
}

class _WorkRow extends StatelessWidget {
  const _WorkRow({required this.work, required this.onTap});
  final AuthorWork work;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final book = work.book;
    final best = book.best;
    return Press(
      onTap: onTap,
      label: [
        book.title,
        ?book.year,
        if (best != null) 'rated ${ratingText(best.average)} on ${best.name}',
        if (work.status != null) shelfNames[work.status] ?? '',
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
            BookCover.of(book, width: 48, heroTag: 'author-${book.id}'),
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
                  Text([?book.year, if (work.readers > 0) '${countText(work.readers)} readers'].join(' · '), style: sans(13, color: Dn.text2)),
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
                          'No ratings yet',
                          style: sans(12, weight: FontWeight.w700, color: Dn.text3),
                        ),
                      if (work.status != null) Tag(shelfNames[work.status] ?? work.status!, background: Dn.goldSoft, color: Dn.gold),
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

/// The author's photo, or their initials on a block of colour when there is none.
class _Photo extends StatelessWidget {
  const _Photo(this.page);
  final AuthorPage page;

  @override
  Widget build(BuildContext context) {
    final initials = page.name.split(RegExp(r'\s+')).where((p) => p.isNotEmpty).map((p) => p[0].toUpperCase()).toList();
    final placeholder = Container(
      color: Dn.ink3,
      alignment: Alignment.center,
      child: Text(initials.isEmpty ? '?' : (initials.length == 1 ? initials.first : '${initials.first}${initials.last}'), style: display(34, color: Dn.gold)),
    );
    return Semantics(
      image: true,
      label: 'Photo of ${page.name}',
      child: Container(
        width: 112,
        height: 140,
        decoration: BoxDecoration(borderRadius: BorderRadius.circular(14), boxShadow: const [Dn.shadow]),
        foregroundDecoration: BoxDecoration(
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0x1AFFFFFF)),
        ),
        clipBehavior: Clip.antiAlias,
        child: page.photoUrl == null
            ? placeholder
            : Image.network(
                page.photoUrl!,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => placeholder,
                frameBuilder: (_, child, frame, sync) => sync || frame != null ? child : placeholder,
              ),
      ),
    );
  }
}
