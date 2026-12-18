import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../main.dart';
import '../palette.dart';
import '../stores.dart';
import '../widgets.dart';
import 'author_screen.dart';
import 'manga_screen.dart';
import 'shell.dart' show openPlayer;

const _statusIcons = {'want': BkIcons.bookmark, 'reading': BkIcons.openBook, 'read': BkIcons.check, 'library': BkIcons.library};
const _statusLabels = {'want': 'Want to read', 'reading': 'Reading', 'read': 'Finished', 'library': 'In your library'};

/// A book: its cover glowing in its own colour, every source's rating, what critics and readers said,
/// a digest by Claude, the audiobook with its chapters and offline download, the shelf, and books like it.
class BookScreen extends StatefulWidget {
  const BookScreen({super.key, required this.bookId, this.initial, this.heroTag});
  final String bookId;

  /// What the screen that opened it already knew: shown at once while the rest loads.
  final Book? initial;
  final Object? heroTag;

  @override
  State<BookScreen> createState() => _BookScreenState();
}

class _BookScreenState extends State<BookScreen> {
  BookDetail? _detail;
  String? _loadError;
  bool _writingDigest = false;
  bool _wholeDescription = false;
  bool _allReviews = false;
  bool _allTracks = false;
  final _openSpoilers = <int>{};
  List<Book>? _similar;
  final _notes = TextEditingController();
  double? _draggedProgress;
  final _seriesKey = GlobalKey();
  final _scroll = ScrollController();

  Api get _api => AppScope.of(context).session.api!;

  @override
  void initState() {
    super.initState();
    _notes.addListener(() => setState(() {}));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_detail == null && _loadError == null) _load();
  }

  @override
  void dispose() {
    _notes.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _show(BookDetail detail) {
    if (!mounted) return;
    setState(() {
      _detail = detail;
      _loadError = null;
      _draggedProgress = null;
      _notes.text = detail.shelf?.notes ?? '';
    });
  }

  Future<void> _loadSimilar() async {
    try {
      final books = await _api.similar(widget.bookId);
      if (mounted) setState(() => _similar = books);
    } catch (_) {
      if (mounted) setState(() => _similar = const []);
    }
  }

  Future<void> _load() async {
    setState(() => _loadError = null);
    if (_similar == null) unawaited(_loadSimilar());
    try {
      final downloads = AppScope.of(context).downloads;
      final detail = await _api.book(widget.bookId);
      // Tracks saved on the phone that have since been narrated again are out of date.
      await downloads.dropStale(detail);
      _show(detail);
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

  Future<bool> _change(Map<String, Object?> change) async {
    try {
      _show(await _api.updateShelf(widget.bookId, change));
      return true;
    } catch (error) {
      if (mounted) reportError(context, error);
      return false;
    }
  }

  Future<void> _writeDigest() async {
    setState(() => _writingDigest = true);
    try {
      _show(await _api.writeDigest(widget.bookId));
    } catch (error) {
      if (mounted) reportError(context, error);
    } finally {
      if (mounted) setState(() => _writingDigest = false);
    }
  }

  Future<void> _listen({int? trackIndex}) async {
    final scope = AppScope.of(context);
    try {
      await scope.player.open(_detail!, _api);
      if (trackIndex != null) {
        final at = scope.player.tracks.indexWhere((t) => t.index == trackIndex);
        if (at >= 0) await scope.player.playTrack(at);
      } else {
        unawaited(scope.player.toggle());
      }
      if (mounted) openPlayer(context);
    } catch (error) {
      if (mounted) reportError(context, error);
    }
  }

  Future<void> _read() async {
    final detail = _detail!;
    final stores = Stores.of(context);
    await Navigator.of(
      context,
      rootNavigator: true,
    ).push(pageRoute(context, MangaScreen(api: _api, book: detail.book, volume: detail.manga!, manga: stores.manga)));
    if (mounted) unawaited(_load());
  }

  void _openAuthor(String name) {
    Navigator.of(context).push(pageRoute(context, AuthorScreen(nameOrKey: name, bookId: widget.bookId)));
  }

  void _openBook(Book book, String tag) {
    Navigator.of(context).push(pageRoute(context, BookScreen(bookId: book.id, initial: book, heroTag: tag)));
  }

  void _shelfSheet() {
    final current = _detail?.shelf?.status;
    showDnSheet<void>(
      context,
      title: current == null ? 'Add to a shelf' : 'Move to a shelf',
      builder: (sheetContext) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
        children: [
          for (final status in ['want', 'reading', 'read'])
            SheetRow(
              on: status == current,
              onColor: Dn.goldSoft,
              onTap: () async {
                Navigator.of(sheetContext).pop();
                if (status == current) return;
                if (await _change({'status': status})) showToast(current == null ? 'Added to ${_statusLabels[status]}' : 'Moved to ${_statusLabels[status]}');
              },
              child: Row(
                children: [
                  BkIcon(_statusIcons[status]!, size: 20, color: status == current ? Dn.gold : Dn.text2),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      _statusLabels[status]!,
                      style: sans(15, weight: FontWeight.w700, color: status == current ? Dn.gold : Dn.text),
                    ),
                  ),
                  if (status == current) const BkIcon(BkIcons.check, size: 20, color: Dn.gold),
                ],
              ),
            ),
          if (current != null)
            SheetRow(
              on: false,
              onTap: () async {
                Navigator.of(sheetContext).pop();
                if (await _change({'remove': true})) showToast('Removed from your shelves');
              },
              child: Row(
                children: [
                  const BkIcon(BkIcons.trash, size: 20, color: Dn.danger),
                  const SizedBox(width: 12),
                  Text(
                    'Remove from shelves',
                    style: sans(15, weight: FontWeight.w700, color: Dn.danger),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _rate(int n) async {
    final shelf = _detail?.shelf;
    if (shelf == null) {
      if (await _change({'status': 'read', 'rating': n})) showToast('Marked as finished and rated $n ${n == 1 ? 'star' : 'stars'}');
      return;
    }
    if (shelf.myRating == n) {
      if (await _change({'rating': 0})) showToast('Rating cleared');
      return;
    }
    if (await _change({'rating': n})) showToast('You rated it $n ${n == 1 ? 'star' : 'stars'}');
  }

  @override
  Widget build(BuildContext context) {
    final detail = _detail;
    final book = detail?.book ?? widget.initial;
    final top = MediaQuery.paddingOf(context).top;
    return Scaffold(
      backgroundColor: Dn.ink0,
      body: Stack(
        children: [
          Positioned.fill(
            child: RefreshIndicator(
              onRefresh: _load,
              color: Dn.gold,
              backgroundColor: Dn.ink2,
              edgeOffset: top + 56,
              child: ListView(
                controller: _scroll,
                physics: const AlwaysScrollableScrollPhysics(),
                padding: EdgeInsets.fromLTRB(16, top + 60, 16, MediaQuery.paddingOf(context).bottom + 24),
                children: [
                  if (book != null) _hero(book, detail),
                  if (detail == null)
                    _loadError == null
                        ? const _Loading()
                        : Padding(
                            padding: const EdgeInsets.only(top: 24),
                            child: Problem(message: _loadError!, onRetry: _load),
                          )
                  else
                    ..._content(detail),
                ],
              ),
            ),
          ),
          Positioned(
            left: 0,
            right: 0,
            top: 0,
            child: _TopBar(scroll: _scroll, title: book?.title ?? '', detail: detail, onRefresh: _load, onRemove: () => _change({'remove': true})),
          ),
        ],
      ),
    );
  }

  /// The cover glowing in its colour, the title, who wrote it, and its tags. It fades and settles as the page scrolls.
  Widget _hero(Book book, BookDetail? detail) {
    final tags = <Widget>[
      for (final c in book.categories.take(3)) Tag(c),
      if (book.pageCount != null) Tag('${book.pageCount} pages', background: Dn.ink2, color: Dn.text3),
      if (book.freeEdition) const Tag('Free edition', background: Dn.gold, color: Dn.goldInk),
      if (detail?.manga != null)
        Tag(detail!.manga!.rightToLeft ? 'Right to left · ${detail.manga!.pages} pages' : 'Left to right · ${detail.manga!.pages} pages'),
      if (detail != null && detail.tracks.isNotEmpty) const Tag('Audiobook', background: Dn.violetSoft, color: Dn.violet),
    ];
    return AnimatedBuilder(
      animation: _scroll,
      builder: (context, child) {
        final offset = _scroll.hasClients ? _scroll.offset.clamp(0.0, 400.0) : 0.0;
        if (calm(context) || offset == 0) return child!;
        return Opacity(
          opacity: (1 - offset / 380).clamp(0.0, 1.0),
          child: Transform.translate(
            offset: Offset(0, offset * 0.35),
            child: Transform.scale(scale: 1 - offset * 0.0003, alignment: Alignment.topCenter, child: child),
          ),
        );
      },
      child: Column(
        children: [
          SizedBox(
            height: 260,
            child: Stack(
              clipBehavior: Clip.none,
              alignment: Alignment.topCenter,
              children: [
                Positioned(
                  top: -70,
                  width: 400,
                  height: 400,
                  child: CoverColor(
                    url: book.coverUrl,
                    seed: book.id,
                    builder: (context, color) => Glow(color: color, opacity: 0.5, breathe: true),
                  ),
                ),
                Rise(child: BookCover.of(book, width: 168, heroTag: widget.heroTag ?? 'book-${book.id}')),
              ],
            ),
          ),
          const SizedBox(height: 18),
          Rise(
            index: 1,
            child: Semantics(
              header: true,
              child: Text(
                book.title,
                textAlign: TextAlign.center,
                style: display(30, color: Dn.text, height: 1.1),
              ),
            ),
          ),
          if (book.subtitle != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                book.subtitle!,
                textAlign: TextAlign.center,
                style: sans(14, color: Dn.text2, height: 1.35),
              ),
            ),
          const SizedBox(height: 6),
          Rise(index: 2, child: _byline(book)),
          if (detail?.series != null)
            Press(
              onTap: () {
                final target = _seriesKey.currentContext;
                if (target != null) Scrollable.ensureVisible(target, duration: motion(context, 400), curve: easeOut);
              },
              label: '${detail!.series!.line}. Show the series',
              excludeChildSemantics: true,
              radius: 10,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
                child: Text(
                  detail.series!.line,
                  textAlign: TextAlign.center,
                  style: sans(14, weight: FontWeight.w700, color: Dn.gold),
                ),
              ),
            ),
          if (tags.isNotEmpty) ...[
            const SizedBox(height: 10),
            Rise(
              index: 2,
              child: Wrap(alignment: WrapAlignment.center, spacing: 6, runSpacing: 6, children: tags),
            ),
          ],
        ],
      ),
    );
  }

  /// The author names, each opening the author's screen, then the year.
  Widget _byline(Book book) {
    if (book.authors.isEmpty) return Text([book.authorLine, ?book.year].join(' · '), style: sans(14, color: Dn.text2));
    return Wrap(
      alignment: WrapAlignment.center,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        for (final (i, name) in book.authors.indexed)
          Semantics(
            link: true,
            label: 'About $name',
            excludeSemantics: true,
            child: InkWell(
              onTap: () => _openAuthor(name),
              borderRadius: BorderRadius.circular(8),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 36),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 6),
                  child: Text(
                    '$name${i < book.authors.length - 1 ? ',' : ''}',
                    style: sans(
                      14,
                      weight: FontWeight.w600,
                      color: Dn.text2,
                    ).copyWith(decoration: TextDecoration.underline, decorationColor: Dn.ink3, decorationThickness: 1.5),
                  ),
                ),
              ),
            ),
          ),
        if (book.year != null) Text('  ·  ${book.year}', style: sans(14, color: Dn.text2)),
      ],
    );
  }

  List<Widget> _content(BookDetail detail) {
    final book = detail.book;
    final sources = _sources(detail);
    final description = book.description?.trim();
    return [
      const SizedBox(height: 20),
      Rise(index: 3, child: _actions(detail)),
      const SizedBox(height: 14),
      Rise(index: 4, child: _myRating(detail)),
      if (detail.shelf == null && book.best != null) ...[const SizedBox(height: 14), Rise(index: 5, child: _highest(book.best!))],
      if (sources.isNotEmpty) _ratings(detail, sources),
      if (description != null && description.isNotEmpty) _about(book, description),
      if (detail.series != null) _series(detail.series!),
      if (detail.opinions?.reception != null) _critics(detail.opinions!.reception!),
      _digest(detail),
      if (detail.opinions != null && detail.opinions!.reviews.isNotEmpty) _reviews(detail.opinions!),
      if (detail.opinions != null && (detail.opinions!.critics.isNotEmpty || detail.opinions!.bestseller != null)) _press(detail.opinions!),
      if (detail.opinions != null && detail.opinions!.discussions.isNotEmpty) _reddit(detail.opinions!.discussions),
      _audio(detail),
      if (detail.shelf != null) _shelf(detail),
      if (_similar == null || _similar!.isNotEmpty) _similarBooks(),
    ];
  }

  Widget _actions(BookDetail detail) {
    final status = detail.shelf?.status;
    final hasAudio = detail.tracks.isNotEmpty;
    final manga = detail.manga;
    final resumeAt = detail.tracks.where((t) => t.index == detail.start?.track).firstOrNull;
    final voice = detail.audio.voiceName;
    final player = AppScope.of(context).player;
    final playingThis = player.book?.id == detail.book.id && player.isPlaying;
    final statusButton = PillButton(
      label: status == null ? 'Want to read' : _statusLabels[status]!,
      icon: status == null ? BkIcons.plus : _statusIcons[status],
      kind: status == null && !hasAudio && manga == null ? PillKind.gold : PillKind.ghost,
      radius: 999,
      semanticLabel: status == null ? 'Add to a shelf' : 'On your shelf: ${_statusLabels[status]}. Change the shelf',
      onTap: _shelfSheet,
    );
    return Column(
      children: [
        Row(
          children: [
            if (hasAudio) ...[
              Expanded(
                flex: 6,
                child: PillButton(
                  label: playingThis ? 'Playing' : 'Listen',
                  icon: BkIcons.headphones,
                  kind: PillKind.violet,
                  radius: 999,
                  onTap: playingThis ? () => openPlayer(context) : () => _listen(),
                ),
              ),
              const SizedBox(width: 10),
            ] else if (manga != null) ...[
              Expanded(
                flex: 6,
                child: PillButton(label: 'Read', icon: BkIcons.openBook, radius: 999, onTap: _read),
              ),
              const SizedBox(width: 10),
            ],
            Expanded(flex: 5, child: statusButton),
          ],
        ),
        if (hasAudio && manga != null) ...[
          const SizedBox(height: 10),
          PillButton(label: 'Read the pages', icon: BkIcons.openBook, kind: PillKind.ghost, radius: 999, onTap: _read),
        ],
        if (hasAudio || manga != null) ...[
          const SizedBox(height: 8),
          Text(
            [
              if (hasAudio)
                [
                  resumeAt != null ? 'Continues at ${resumeAt.title}' : 'Starts at ${detail.tracks.first.title}',
                  if (voice != null) 'read by $voice',
                ].join(' · '),
              if (manga != null) manga.page > 1 ? 'Page ${manga.page} of ${manga.pages}' : plural(manga.pages, 'page'),
            ].join('  ·  '),
            textAlign: TextAlign.center,
            style: sans(12, color: Dn.text3),
          ),
        ],
      ],
    );
  }

  Widget _myRating(BookDetail detail) {
    final mine = detail.shelf?.myRating ?? 0;
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 2, 4, 2),
      decoration: BoxDecoration(
        color: Dn.ink1,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Dn.line),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              mine == 0 ? (detail.shelf == null ? 'Read it? Rate it' : 'Your rating') : 'You rated it $mine',
              style: sans(13, weight: FontWeight.w600, color: Dn.text2),
            ),
          ),
          Semantics(
            container: true,
            label: 'Your rating',
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (var n = 1; n <= 5; n++)
                  Semantics(
                    selected: mine == n,
                    child: Press(
                      onTap: () => _rate(n),
                      label: 'Rate $n ${n == 1 ? 'star' : 'stars'}',
                      excludeChildSemantics: true,
                      radius: 22,
                      child: SizedBox(
                        width: 48,
                        height: 48,
                        child: Center(
                          child: TweenAnimationBuilder<double>(
                            tween: Tween(end: mine >= n ? 1 : 0),
                            duration: motion(context, 250),
                            builder: (context, t, _) => Transform.scale(
                              scale: 1 + 0.15 * math.sin(t * math.pi),
                              child: BkIcon(BkIcons.starOutline, size: 26, color: Color.lerp(Dn.text3, Dn.gold, t), fill: t > 0.5 ? Dn.gold : null),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _highest(BestRating best) => Panel(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const Expanded(child: Eyebrow('Highest rating')),
            Text(
              best.name,
              style: sans(12, weight: FontWeight.w700, color: Dn.text2),
            ),
          ],
        ),
        const SizedBox(height: 6),
        Wrap(
          crossAxisAlignment: WrapCrossAlignment.end,
          spacing: 10,
          children: [
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const BkIcon(BkIcons.star, size: 26, color: Dn.gold),
                const SizedBox(width: 6),
                Text(ratingText(best.average), style: display(40, color: Dn.text, height: 1)),
              ],
            ),
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(best.few ? '${plural(best.count, 'rating')} (few ratings)' : plural(best.count, 'rating'), style: sans(13, color: Dn.text2)),
            ),
          ],
        ),
        const SizedBox(height: 12),
        GrowBar(best.average / 5, height: 6),
      ],
    ),
  );

  List<({String name, double average, int count, String? url})> _sources(BookDetail detail) {
    final found = detail.opinions?.ratings ?? [];
    if (found.isNotEmpty) return [for (final r in found) (name: r.name, average: r.average, count: r.count, url: r.url)];
    final entries = detail.book.ratings.entries.toList()..sort((a, b) => b.value.count.compareTo(a.value.count));
    return [for (final e in entries) (name: ratingSourceNames[e.key] ?? e.key, average: e.value.average, count: e.value.count, url: null)];
  }

  Widget _ratings(BookDetail detail, List<({String name, double average, int count, String? url})> sources) {
    final readers = detail.opinions;
    return _Section(
      title: 'Ratings',
      children: [
        LayoutBuilder(
          builder: (context, box) {
            // Three across, as in the design, however many sources there are.
            const columns = 3;
            final width = (box.maxWidth - 8 * (columns - 1)) / columns;
            return Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final (i, s) in sources.indexed)
                  SizedBox(
                    width: width,
                    child: Rise(
                      index: i,
                      child: Press(
                        onTap: s.url == null ? null : () => launchUrl(Uri.parse(s.url!), mode: LaunchMode.externalApplication),
                        label: '${s.name}: ${ratingText(s.average)} out of 5, ${plural(s.count, 'rating')}',
                        excludeChildSemantics: true,
                        radius: 16,
                        child: Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: Dn.ink1,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: Dn.line),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                s.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: sans(11, weight: FontWeight.w700, color: Dn.text3),
                              ),
                              const SizedBox(height: 4),
                              Text(ratingText(s.average), style: display(28, color: Dn.text, height: 1)),
                              const SizedBox(height: 8),
                              GrowBar(s.average / 5, delay: i * 90 + 150),
                              const SizedBox(height: 6),
                              Text('${countText(s.count)} ${s.count == 1 ? 'rating' : 'ratings'}', maxLines: 1, style: sans(11, color: Dn.text2)),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            );
          },
        ),
        if (readers?.wantToRead != null) ...[
          const SizedBox(height: 12),
          Panel(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Eyebrow('Open Library readers'),
                const SizedBox(height: 10),
                Row(
                  children: [
                    for (final (n, label) in [(readers!.wantToRead, 'want to read'), (readers.reading, 'reading'), (readers.read, 'read')])
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(countText(n ?? 0), style: display(20, color: Dn.text)),
                            Text(label, style: sans(11, color: Dn.text3)),
                          ],
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }

  Widget _about(Book book, String text) {
    final long = text.length > 320;
    final meta = [
      if (book.pageCount != null) '${book.pageCount} pages',
      if (book.published != null) 'published ${book.year ?? book.published}',
      if (book.freeEdition) 'Free edition from Internet Archive',
    ];
    return _Section(
      title: 'About the book',
      children: [
        AnimatedSize(
          duration: motion(context, 380),
          curve: easeOut,
          alignment: Alignment.topCenter,
          child: Text(
            text,
            maxLines: long && !_wholeDescription ? 6 : null,
            overflow: long && !_wholeDescription ? TextOverflow.fade : null,
            style: serif(17, color: Dn.prose, height: 1.7),
          ),
        ),
        if (long) _TextLink(_wholeDescription ? 'Show less' : 'Read the full description', () => setState(() => _wholeDescription = !_wholeDescription)),
        if (meta.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text(meta.join(' · '), style: sans(12, color: Dn.text3, height: 1.4)),
          ),
      ],
    );
  }

  Widget _series(SeriesInfo series) {
    final finished = series.books.where((b) => b.status == 'read').length;
    final line = MediaQuery.textScalerOf(context).scale(13) * 1.3;
    return _Section(
      key: _seriesKey,
      title: 'Series',
      note: series.sourceName,
      children: [
        Text(
          [
            series.numbered ? '${series.name}: ${plural(series.total, 'book')} in reading order' : '${series.name}: in order of publication',
            if (finished > 0) 'you have finished $finished',
          ].join(', '),
          style: sans(13, color: Dn.text2, height: 1.45),
        ),
        SizedBox(
          height: 156 + 12 + 16 + line * 2 + 34 + 16,
          child: ListView.separated(
            clipBehavior: Clip.none,
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.only(top: 12),
            itemCount: series.books.length,
            separatorBuilder: (_, _) => const SizedBox(width: 14),
            itemBuilder: (context, i) {
              final member = series.books[i];
              final b = member.book;
              final tag = 'series-${b.id}-$i';
              final status = member.status;
              final mark = member.current
                  ? ('This book', false)
                  : member.next && series.nextLabel != null
                  ? (series.nextLabel!, true)
                  : status != null
                  ? (shelfNames[status] ?? status, status == 'reading')
                  : null;
              return Rise(
                index: i,
                child: SizedBox(
                  width: 104,
                  child: Press(
                    onTap: member.id == null || member.current ? null : () => _openBook(b, tag),
                    label: [if (series.numbered && member.position != null) 'Book ${member.position}', b.title, if (mark != null) mark.$1].join(', '),
                    excludeChildSemantics: true,
                    radius: 10,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          decoration: member.next
                              ? BoxDecoration(
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: Dn.gold, width: 2),
                                )
                              : null,
                          padding: EdgeInsets.all(member.next ? 2 : 0),
                          child: Opacity(
                            opacity: member.id == null ? 0.7 : 1,
                            child: BookCover.of(b, width: member.next ? 100 : 104, heroTag: tag),
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(series.numbered && member.position != null ? 'BOOK ${member.position}' : (b.year ?? ''), style: eyebrowStyle()),
                        Text(
                          b.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: sans(13, weight: FontWeight.w700, color: Dn.text, height: 1.3),
                        ),
                        if (mark != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 6),
                            child: Tag(mark.$1, background: mark.$2 ? Dn.gold : Dn.ink3, color: mark.$2 ? Dn.goldInk : Dn.text2),
                          ),
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
        ),
        if (series.url != null) _SourceLink('From ${series.sourceName}', series.url!),
      ],
    );
  }

  /// What critics said: the Reception section of the book's Wikipedia article, as cards to swipe through.
  Widget _critics(Reception reception) {
    final paragraphs = reception.paragraphs;
    void openAll() => showDnSheet<void>(
      context,
      title: 'What critics said',
      subtitle: '“${reception.article}”, Wikipedia (CC BY-SA)',
      builder: (sheetContext) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 12),
        children: [
          for (final p in paragraphs) ...[
            if (p.heading != null)
              Padding(
                padding: const EdgeInsets.only(top: 10, bottom: 4),
                child: Eyebrow(p.heading!, color: Dn.gold),
              ),
            Text(p.text, style: serif(16, color: Dn.prose, height: 1.65)),
            const SizedBox(height: 12),
          ],
          _SourceLink('Open the article', reception.url),
        ],
      ),
    );
    return _Section(
      title: 'Critics',
      note: 'Wikipedia · Reception',
      children: [
        SizedBox(
          height: 300,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            clipBehavior: Clip.none,
            padding: const EdgeInsets.only(top: 12),
            itemCount: paragraphs.length,
            separatorBuilder: (_, _) => const SizedBox(width: 14),
            itemBuilder: (context, i) {
              final p = paragraphs[i];
              return Rise(
                index: i,
                child: SizedBox(
                  width: 280,
                  child: Press(
                    onTap: openAll,
                    label: '${p.heading ?? 'Reception'}: ${p.text}',
                    excludeChildSemantics: true,
                    radius: 20,
                    scale: 0.98,
                    child: Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: Dn.ink1,
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: Dn.line),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Eyebrow(p.heading ?? 'Reception', color: Dn.gold),
                          const SizedBox(height: 10),
                          Expanded(
                            child: Text(
                              p.text,
                              overflow: TextOverflow.fade,
                              style: serif(15, color: Dn.prose, height: 1.65),
                            ),
                          ),
                          const SizedBox(height: 10),
                          Text(
                            '“${reception.article}”, Wikipedia',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: sans(11, color: Dn.text3),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _digest(BookDetail detail) {
    final digest = detail.digest;
    Widget points(String heading, Color dot, List<String> items) => Padding(
      padding: const EdgeInsets.only(top: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Eyebrow(heading, color: dot == Dn.gold ? Dn.gold : Dn.text3),
          for (final (i, point) in items.indexed)
            Rise(
              index: i,
              child: Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      margin: const EdgeInsets.only(top: 10, right: 10),
                      width: 6,
                      height: 6,
                      decoration: BoxDecoration(color: dot, shape: BoxShape.circle),
                    ),
                    Expanded(
                      child: Text(point, style: serif(16, color: Dn.prose, height: 1.6)),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );

    final Widget body;
    if (_writingDigest) {
      body = Panel(
        key: const ValueKey('writing'),
        border: const Color(0x4DA99BFF),
        child: Semantics(
          label: 'Writing the digest',
          child: const Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Eyebrow('Writing the digest… about a minute', color: Dn.violet),
              SizedBox(height: 14),
              Skeleton(widthFactor: 0.92),
              SizedBox(height: 10),
              Skeleton(widthFactor: 0.78),
              SizedBox(height: 10),
              Skeleton(widthFactor: 0.86),
              SizedBox(height: 10),
              Skeleton(widthFactor: 0.6),
            ],
          ),
        ),
      );
    } else if (digest != null) {
      body = Rise(
        key: const ValueKey('digest'),
        child: Panel(
          border: const Color(0x4DA99BFF),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const BkIcon(BkIcons.sparkle, size: 18, color: Dn.violet),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Eyebrow(
                      'Digest by Claude · ${digest.sources.isEmpty ? 'reviews on the web' : plural(digest.sources.length, 'source')}',
                      color: Dn.violet,
                    ),
                  ),
                ],
              ),
              if (digest.summary.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Text(digest.summary, style: serif(16, color: Dn.prose, height: 1.6)),
                ),
              if (digest.praise.isNotEmpty) points('What readers praise', Dn.gold, digest.praise),
              if (digest.complaints.isNotEmpty) points('What readers criticise', Dn.text3, digest.complaints),
              if (digest.bestFor.isNotEmpty)
                Container(
                  margin: const EdgeInsets.only(top: 14),
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(color: Dn.ink2, borderRadius: BorderRadius.circular(14)),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Eyebrow('Who it is for'),
                      const SizedBox(height: 6),
                      Text(digest.bestFor, style: serif(16, color: Dn.text, height: 1.5)),
                    ],
                  ),
                ),
              if (digest.sources.isNotEmpty) ...[
                const SizedBox(height: 14),
                const Eyebrow('Sources'),
                for (final s in digest.sources) _SourceLink(s.title, s.url, strong: true),
              ],
              const SizedBox(height: 8),
              Text(
                'Written by Claude from the reviews it found. It can be wrong; open the sources for the full reviews.',
                style: sans(11, color: Dn.text3, height: 1.4),
              ),
            ],
          ),
        ),
      );
    } else {
      body = const SizedBox.shrink(key: ValueKey('none'));
    }

    return _Section(
      title: 'Review digest',
      children: [
        AnimatedSwitcher(duration: motion(context, 380), child: body),
        if (!_writingDigest && detail.digestAvailable) ...[
          SizedBox(height: digest == null ? 0 : 12),
          PillButton(
            label: digest == null ? 'Write a digest' : 'Write it again',
            icon: BkIcons.sparkles,
            kind: digest == null ? PillKind.gold : PillKind.ghost,
            onTap: _writeDigest,
          ),
          if (digest == null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                'Claude reads the reviews and sums them up. Costs a few cents.',
                textAlign: TextAlign.center,
                style: sans(12, color: Dn.text3),
              ),
            ),
        ],
        if (!detail.digestAvailable && digest == null)
          Text('Add a Claude API key in the Bookly web app (Admin) to get a summary of this book’s reviews.', style: sans(13, color: Dn.text3, height: 1.45)),
      ],
    );
  }

  Widget _reviews(Opinions opinions) {
    final shown = _allReviews ? opinions.reviews : opinions.reviews.take(3).toList();
    final more = opinions.reviews.length - 3;
    return _Section(
      title: 'Reader reviews',
      children: [
        for (final (i, review) in shown.indexed)
          Padding(
            padding: EdgeInsets.only(top: i == 0 ? 0 : 10),
            child: Panel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (review.rating != null)
                    Semantics(
                      label: '${review.rating} out of 5 stars',
                      excludeSemantics: true,
                      child: Row(
                        children: [
                          for (var n = 1; n <= 5; n++)
                            BkIcon(n <= review.rating! ? BkIcons.star : BkIcons.starOutline, size: 15, color: n <= review.rating! ? Dn.gold : Dn.text3),
                        ],
                      ),
                    ),
                  if (review.title != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Text(
                        review.title!,
                        style: sans(15, weight: FontWeight.w700, color: Dn.text),
                      ),
                    ),
                  const SizedBox(height: 6),
                  if (review.spoiler && !_openSpoilers.contains(i))
                    Align(alignment: Alignment.centerLeft, child: _TextLink('Contains spoilers. Show the review', () => setState(() => _openSpoilers.add(i))))
                  else
                    Text(review.text, style: serif(15, color: Dn.prose, height: 1.6)),
                  const SizedBox(height: 8),
                  Text(
                    [review.author, if (review.sourceName.isNotEmpty) 'on ${review.sourceName}', if (review.date != null) '${review.date!.year}'].join(' · '),
                    style: sans(12, color: Dn.text3),
                  ),
                ],
              ),
            ),
          ),
        if (more > 0)
          _TextLink(
            _allReviews ? 'Show fewer reviews' : 'Show $more more ${more == 1 ? 'review' : 'reviews'}',
            () => setState(() => _allReviews = !_allReviews),
          ),
        for (final link
            in opinions.reviewLinks.isNotEmpty ? opinions.reviewLinks : [if (opinions.reviewsUrl != null) (name: 'Apple Books', url: opinions.reviewsUrl!)])
          _SourceLink('All reviews on ${link.name}', link.url),
      ],
    );
  }

  Widget _press(Opinions opinions) {
    final run = opinions.bestseller;
    return _Section(
      title: 'From the press',
      children: [
        if (run != null)
          Container(
            margin: EdgeInsets.only(bottom: opinions.critics.isEmpty ? 0 : 10),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: Dn.goldSoft, borderRadius: BorderRadius.circular(16)),
            child: Text(
              [
                'On The New York Times best-seller list for ${plural(run.weeks, 'week')}, reaching No. ${run.bestRank}',
                if (run.lists.isNotEmpty) ' on ${run.lists.join(' and ')}',
                if (run.firstDate != null) ', first listed ${shortDate(run.firstDate!)}',
                '.',
              ].join(),
              style: sans(14, color: Dn.text, height: 1.45),
            ),
          ),
        for (final (i, review) in opinions.critics.indexed)
          Padding(
            padding: EdgeInsets.only(top: i == 0 ? 0 : 10),
            child: Press(
              onTap: () => launchUrl(Uri.parse(review.url), mode: LaunchMode.externalApplication),
              label: '${review.headline}, ${review.sourceName}. Open the review',
              excludeChildSemantics: true,
              radius: 20,
              scale: 0.98,
              child: Panel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      review.headline,
                      style: sans(15, weight: FontWeight.w700, color: Dn.text, height: 1.35),
                    ),
                    if (review.summary != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Text(review.summary!, style: serif(15, color: Dn.prose, height: 1.6)),
                      ),
                    const SizedBox(height: 8),
                    Text([review.sourceName, if (review.date != null) shortDate(review.date!)].join(' · '), style: sans(12, color: Dn.text3)),
                  ],
                ),
              ),
            ),
          ),
        _SourceLink('Data provided by The New York Times', 'https://developer.nytimes.com'),
      ],
    );
  }

  Widget _reddit(List<Discussion> threads) => _Section(
    title: 'Talked about on Reddit',
    children: [
      for (final (i, thread) in threads.indexed)
        Padding(
          padding: EdgeInsets.only(top: i == 0 ? 0 : 10),
          child: Panel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Press(
                  onTap: () => launchUrl(Uri.parse(thread.url), mode: LaunchMode.externalApplication),
                  label: '${thread.title}. Open the thread',
                  excludeChildSemantics: true,
                  radius: 8,
                  child: Text(
                    thread.title,
                    style: sans(15, weight: FontWeight.w700, color: Dn.text, height: 1.35),
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  [
                    'r/${thread.subreddit}',
                    '${countText(thread.score)} ${thread.score == 1 ? 'point' : 'points'}',
                    '${countText(thread.comments)} ${thread.comments == 1 ? 'comment' : 'comments'}',
                    if (thread.date != null) shortDate(thread.date!),
                  ].join(' · '),
                  style: sans(12, color: Dn.text3),
                ),
                for (final quote in thread.quotes)
                  Container(
                    margin: const EdgeInsets.only(top: 12),
                    padding: const EdgeInsets.only(left: 12),
                    decoration: const BoxDecoration(
                      border: Border(left: BorderSide(color: Dn.violet, width: 2)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(quote.text, style: serif(15, color: Dn.prose, height: 1.55)),
                        const SizedBox(height: 4),
                        Text('u/${quote.author} · ${countText(quote.score)} ${quote.score == 1 ? 'point' : 'points'}', style: sans(12, color: Dn.text3)),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ),
    ],
  );

  Widget _audio(BookDetail detail) {
    final audio = detail.audio;
    final tracks = detail.tracks;
    if (audio.state == 'none' && tracks.isEmpty) {
      return _Section(
        title: 'Audiobook',
        children: [
          Panel(
            child: Row(
              children: [
                const BkIcon(BkIcons.mic, size: 22, color: Dn.violet),
                const SizedBox(width: 12),
                Expanded(
                  child: Text('No audiobook for this book yet. Narrate it from Admin in the Bookly web app.', style: sans(14, color: Dn.text2, height: 1.45)),
                ),
              ],
            ),
          ),
        ],
      );
    }
    final scope = AppScope.of(context);
    final voice = audio.voiceName;
    final total = math.max(audio.tracksTotal, tracks.length);
    final seconds = tracks.fold<double>(0, (sum, t) => sum + t.seconds);
    return ListenableBuilder(
      listenable: Listenable.merge([scope.downloads, scope.player]),
      builder: (context, _) {
        final downloads = scope.downloads;
        final player = scope.player;
        final saved = downloads.count(detail.book.id, tracks);
        final progress = downloads.inProgress[detail.book.id];
        final whole = tracks.isNotEmpty && saved == tracks.length;
        final shownTracks = _allTracks ? tracks : tracks.take(6).toList();
        final loadedHere = player.book?.id == detail.book.id;
        final current = loadedHere ? player.currentTrack?.index : null;
        return _Section(
          title: 'Audiobook',
          note: voice == null ? null : 'Read by $voice',
          noteColor: Dn.violet,
          children: [
            Text(
              tracks.isEmpty
                  ? 'No chapters ready yet'
                  : [
                      plural(tracks.length, 'track'),
                      'about ${spokenLength(seconds)}',
                      if (tracks.length < total) '${tracks.length} of $total ready',
                    ].join(' · '),
              style: sans(13, color: Dn.text3),
            ),
            if (audio.narrating) ...[
              const SizedBox(height: 12),
              Panel(
                border: const Color(0x4DA99BFF),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const EqBars(),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            audio.state == 'queued' ? 'Waiting to be narrated' : 'Narrating track ${(audio.tracksReady + 1).clamp(1, total)} of $total',
                            style: sans(14, weight: FontWeight.w700, color: Dn.text),
                          ),
                        ),
                        Text(
                          '${audio.percent}%',
                          style: sans(13, weight: FontWeight.w800, color: Dn.violet, tabular: true),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    GrowBar(audio.percent / 100, color: Dn.violet),
                    const SizedBox(height: 10),
                    Text(
                      [
                        '${voice ?? 'The narrator'} is recording this book on your server.',
                        if (audio.minutesLeft != null)
                          'About ${audio.minutesLeft! >= 90 ? '${(audio.minutesLeft! / 60).round()} hours' : '${audio.minutesLeft} min'} to go.',
                        if (tracks.isNotEmpty) 'You can start with the tracks that are ready.',
                      ].join(' '),
                      style: sans(12, color: Dn.text3, height: 1.45),
                    ),
                  ],
                ),
              ),
            ] else if (audio.state == 'failed') ...[
              const SizedBox(height: 12),
              Panel(
                border: const Color(0x59FF7A6B),
                child: Text('Narration stopped: ${audio.error ?? 'unknown error'}', style: sans(14, color: Dn.danger, height: 1.45)),
              ),
            ],
            if (tracks.isNotEmpty) ...[
              const SizedBox(height: 14),
              _DownloadRow(
                saved: saved,
                total: tracks.length,
                progress: progress,
                bytes: saved > 0 ? downloads.bytes(detail.book.id) : 0,
                onToggle: () async {
                  if (progress != null) {
                    downloads.cancel(detail.book.id);
                    showToast('Download stopped. What arrived stays on this phone.');
                  } else if (whole) {
                    await downloads.removeBook(detail.book.id);
                    showToast('Removed the download');
                  } else {
                    try {
                      await downloads.downloadBook(_api, detail);
                      if (downloads.count(detail.book.id, tracks) == tracks.length) showToast('${detail.book.title} is saved on this phone');
                    } catch (error) {
                      if (context.mounted) reportError(context, error);
                    }
                  }
                },
              ),
              const SizedBox(height: 8),
              Container(
                decoration: BoxDecoration(
                  color: Dn.ink1,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: Dn.line),
                ),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: [
                    for (final (n, t) in shownTracks.indexed)
                      _TrackRow(
                        number: n + 1,
                        track: t,
                        current: t.index == current,
                        playing: t.index == current && player.isPlaying,
                        onPhone: downloads.has(detail.book.id, t.index),
                        onTap: () => _listen(trackIndex: t.index),
                      ),
                    if (tracks.length > 6)
                      Press(
                        onTap: () => setState(() => _allTracks = !_allTracks),
                        label: _allTracks ? 'Show fewer tracks' : 'Show all ${tracks.length} tracks',
                        excludeChildSemantics: true,
                        radius: 0,
                        scale: 0.99,
                        child: SizedBox(
                          height: 48,
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(
                                _allTracks ? 'Show fewer' : 'Show all ${tracks.length} tracks',
                                style: sans(13, weight: FontWeight.w700, color: Dn.violet),
                              ),
                              const SizedBox(width: 6),
                              AnimatedRotation(
                                turns: _allTracks ? 0.5 : 0,
                                duration: motion(context, 300),
                                child: const BkIcon(BkIcons.down, size: 16, color: Dn.violet),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ],
        );
      },
    );
  }

  Widget _shelf(BookDetail detail) {
    final shelf = detail.shelf!;
    final progress = (_draggedProgress ?? shelf.progress).clamp(0.0, 1.0);
    return _Section(
      title: 'Your shelf',
      note: _statusLabels[shelf.status],
      children: [
        Panel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (shelf.owned)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Row(
                    children: [
                      const BkIcon(BkIcons.playBooks, size: 16, color: Dn.ok),
                      const SizedBox(width: 6),
                      Text('In your Google Play Books library', style: sans(13, color: Dn.text2)),
                    ],
                  ),
                ),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Progress',
                      style: sans(14, weight: FontWeight.w700, color: Dn.text),
                    ),
                  ),
                  Text(
                    '${(progress * 100).round()}%',
                    style: sans(14, weight: FontWeight.w800, color: Dn.gold, tabular: true),
                  ),
                ],
              ),
              SliderTheme(
                data: const SliderThemeData(
                  trackHeight: 5,
                  activeTrackColor: Dn.gold,
                  inactiveTrackColor: Dn.ink3,
                  thumbColor: Dn.text,
                  overlayColor: Color(0x40F5B544),
                  thumbShape: RoundSliderThumbShape(enabledThumbRadius: 9, elevation: 0, pressedElevation: 0),
                  overlayShape: RoundSliderOverlayShape(overlayRadius: 20),
                ),
                child: Slider(
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  value: progress,
                  semanticFormatterCallback: (v) => '${(v * 100).round()} percent read',
                  onChanged: (v) => setState(() => _draggedProgress = v),
                  onChangeEnd: (v) => _change({'progress': (v * 100).round() / 100}),
                ),
              ),
              Text(
                detail.tracks.isEmpty ? 'Drag to set how far you have read.' : 'Follows the audiobook. Drag to set it by hand.',
                style: sans(12, color: Dn.text3),
              ),
              const SizedBox(height: 16),
              Text(
                'Notes',
                style: sans(14, weight: FontWeight.w700, color: Dn.text),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _notes,
                minLines: 3,
                maxLines: 8,
                textCapitalization: TextCapitalization.sentences,
                style: serif(16, color: Dn.text, height: 1.5),
                decoration: InputDecoration(
                  hintText: 'What you want to remember about this book',
                  hintStyle: serif(16, color: Dn.text3, height: 1.5),
                ),
              ),
              AnimatedSize(
                duration: motion(context, 250),
                child: _notes.text != (shelf.notes ?? '')
                    ? Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: PillButton(
                          label: 'Save notes',
                          kind: PillKind.ghost,
                          height: 48,
                          onTap: () async {
                            if (await _change({'notes': _notes.text})) showToast('Notes saved');
                          },
                        ),
                      )
                    : const SizedBox(width: double.infinity),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _similarBooks() {
    final books = _similar;
    final line = MediaQuery.textScalerOf(context).scale(13) * 1.3;
    return _Section(
      title: 'Similar books',
      children: [
        SizedBox(
          height: 156 + 10 + line * 2 + 18 + 16,
          child: books == null
              ? ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.only(top: 8),
                  itemCount: 4,
                  separatorBuilder: (_, _) => const SizedBox(width: 14),
                  itemBuilder: (_, _) => const Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Skeleton(width: 104, height: 156, radius: 10),
                      SizedBox(height: 10),
                      Skeleton(width: 90, height: 12),
                      SizedBox(height: 6),
                      Skeleton(width: 60, height: 10),
                    ],
                  ),
                )
              : ListView.separated(
                  scrollDirection: Axis.horizontal,
                  clipBehavior: Clip.none,
                  padding: const EdgeInsets.only(top: 8),
                  itemCount: books.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 14),
                  itemBuilder: (context, i) {
                    final b = books[i];
                    final tag = 'similar-${b.id}';
                    final best = b.best;
                    return Rise(
                      index: i,
                      child: SizedBox(
                        width: 104,
                        child: Press(
                          onTap: () => _openBook(b, tag),
                          label: '${b.title}, ${b.authorLine}',
                          excludeChildSemantics: true,
                          radius: 10,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Stack(
                                clipBehavior: Clip.none,
                                children: [
                                  Positioned(
                                    left: -14,
                                    top: 4,
                                    width: 132,
                                    height: 180,
                                    child: CoverColor(
                                      url: b.coverUrl,
                                      seed: b.id,
                                      builder: (context, c) => Glow(color: c, opacity: 0.5),
                                    ),
                                  ),
                                  BookCover.of(b, width: 104, heroTag: tag),
                                ],
                              ),
                              const SizedBox(height: 10),
                              Text(
                                b.title,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: sans(13, weight: FontWeight.w700, color: Dn.text, height: 1.3),
                              ),
                              Text(
                                best == null ? b.authorLine : '★ ${ratingText(best.average)} · ${best.name}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: sans(12, color: best == null ? Dn.text3 : Dn.gold, weight: FontWeight.w600),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

/// The bar over the book: back, the title once the cover has scrolled away, and more actions.
class _TopBar extends StatelessWidget {
  const _TopBar({required this.scroll, required this.title, required this.detail, required this.onRefresh, required this.onRemove});
  final ScrollController scroll;
  final String title;
  final BookDetail? detail;
  final VoidCallback onRefresh;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    return AnimatedBuilder(
      animation: scroll,
      builder: (context, _) {
        final offset = scroll.hasClients ? scroll.offset : 0.0;
        final solid = offset > 40;
        final titled = offset > 300;
        final bar = AnimatedContainer(
          duration: motion(context, 300),
          padding: EdgeInsets.fromLTRB(8, top, 8, 0),
          height: top + 56,
          decoration: BoxDecoration(
            color: solid ? const Color(0xE60B0C16) : const Color(0x000B0C16),
            border: Border(bottom: BorderSide(color: solid ? Dn.line : Colors.transparent)),
          ),
          child: Row(
            children: [
              RoundButton(BkIcons.back, label: 'Back', color: Dn.text, background: const Color(0xB3121422), onTap: () => Navigator.of(context).maybePop()),
              const SizedBox(width: 6),
              Expanded(
                child: AnimatedOpacity(
                  opacity: titled ? 1 : 0,
                  duration: motion(context, 300),
                  child: AnimatedSlide(
                    offset: titled ? Offset.zero : const Offset(0, 0.4),
                    duration: motion(context, 300),
                    child: Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: display(17, color: Dn.text),
                    ),
                  ),
                ),
              ),
              if (detail != null)
                PopupMenuButton<String>(
                  tooltip: 'More actions',
                  position: PopupMenuPosition.under,
                  icon: Container(
                    width: 40,
                    height: 40,
                    decoration: const BoxDecoration(color: Color(0xB3121422), shape: BoxShape.circle),
                    alignment: Alignment.center,
                    child: const BkIcon(BkIcons.more, color: Dn.text),
                  ),
                  onSelected: (action) => action == 'remove' ? onRemove() : onRefresh(),
                  itemBuilder: (context) => [
                    const PopupMenuItem(value: 'refresh', child: Text('Refresh')),
                    if (detail!.shelf != null)
                      PopupMenuItem(
                        value: 'remove',
                        child: Text('Remove from shelves', style: sans(15, color: Dn.danger)),
                      ),
                  ],
                ),
            ],
          ),
        );
        // Once the page has scrolled under it, the bar frosts what passes beneath.
        return solid
            ? ClipRect(
                child: BackdropFilter(filter: ui.ImageFilter.blur(sigmaX: 14, sigmaY: 14), child: bar),
              )
            : bar;
      },
    );
  }
}

class _Loading extends StatelessWidget {
  const _Loading();

  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.only(top: 22),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Skeleton(height: 52, radius: 26, widthFactor: 1)),
            SizedBox(width: 10),
            Expanded(child: Skeleton(height: 52, radius: 26, widthFactor: 1)),
          ],
        ),
        SizedBox(height: 14),
        Skeleton(height: 52, radius: 16, widthFactor: 1),
        SizedBox(height: 30),
        Skeleton(height: 20, widthFactor: 0.4),
        SizedBox(height: 14),
        Row(
          children: [
            Expanded(child: Skeleton(height: 96, radius: 16, widthFactor: 1)),
            SizedBox(width: 8),
            Expanded(child: Skeleton(height: 96, radius: 16, widthFactor: 1)),
            SizedBox(width: 8),
            Expanded(child: Skeleton(height: 96, radius: 16, widthFactor: 1)),
          ],
        ),
        SizedBox(height: 30),
        Skeleton(height: 14, widthFactor: 0.95),
        SizedBox(height: 10),
        Skeleton(height: 14, widthFactor: 0.88),
        SizedBox(height: 10),
        Skeleton(height: 14, widthFactor: 0.7),
      ],
    ),
  );
}

/// A part of the book's page: a Fraunces title (with a note on the right), then its content.
class _Section extends StatelessWidget {
  const _Section({super.key, required this.title, required this.children, this.note, this.noteColor = Dn.text3});
  final String title;
  final String? note;
  final Color noteColor;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 30),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionTitle(title, trailing: note == null ? null : trailingNote(note!, color: noteColor)),
        const SizedBox(height: 12),
        ...children,
      ],
    ),
  );
}

class _TextLink extends StatelessWidget {
  const _TextLink(this.label, this.onTap);
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.centerLeft,
    child: Press(
      onTap: onTap,
      radius: 10,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 44),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 2),
          child: Text(
            label,
            style: sans(14, weight: FontWeight.w700, color: Dn.gold),
          ),
        ),
      ),
    ),
  );
}

class _SourceLink extends StatelessWidget {
  const _SourceLink(this.label, this.url, {this.strong = false});
  final String label;
  final String url;
  final bool strong;

  @override
  Widget build(BuildContext context) => Press(
    onTap: () => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication),
    label: '$label. Opens in the browser',
    excludeChildSemantics: true,
    radius: 10,
    child: ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 44),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          children: [
            Flexible(
              child: Text(
                label,
                style: sans(13, weight: strong ? FontWeight.w700 : FontWeight.w600, color: strong ? Dn.gold : Dn.text3, height: 1.35),
              ),
            ),
            const SizedBox(width: 6),
            BkIcon(BkIcons.external, size: 14, color: strong ? Dn.gold : Dn.text3),
          ],
        ),
      ),
    ),
  );
}

/// "Download for offline": a ring that fills as the tracks arrive, and a switch.
class _DownloadRow extends StatelessWidget {
  const _DownloadRow({required this.saved, required this.total, required this.progress, required this.bytes, required this.onToggle});
  final int saved;
  final int total;
  final double? progress;
  final int bytes;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    final busy = progress != null;
    final whole = saved == total;
    final on = busy || whole;
    final ring = busy ? progress! : saved / total;
    final color = whole && !busy ? Dn.ok : Dn.violet;
    final sub = busy
        ? 'Downloading… ${(progress! * 100).round()}%'
        : whole
        ? 'Saved on this phone · ${fileSize(bytes)}'
        : saved > 0
        ? '$saved of $total tracks on this phone'
        : 'Listen without a connection';
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
      decoration: BoxDecoration(
        color: Dn.ink1,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Dn.line),
      ),
      child: Row(
        children: [
          SizedBox(
            width: 44,
            height: 44,
            child: TweenAnimationBuilder<double>(
              tween: Tween(end: ring),
              duration: motion(context, 600),
              curve: easeOut,
              builder: (context, v, _) => CustomPaint(
                painter: _Ring(v, color),
                child: Center(child: BkIcon(whole && !busy ? BkIcons.check : BkIcons.download, size: 18, color: color)),
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Download for offline',
                  style: sans(14, weight: FontWeight.w700, color: Dn.text),
                ),
                AnimatedSwitcher(
                  duration: motion(context, 250),
                  child: Text(
                    sub,
                    key: ValueKey(sub),
                    style: sans(12, color: whole && !busy ? Dn.ok : Dn.text3, tabular: true),
                  ),
                ),
              ],
            ),
          ),
          Semantics(
            toggled: on,
            child: Press(
              onTap: onToggle,
              label: busy ? 'Stop the download' : (whole ? 'Remove the download' : 'Download for offline'),
              excludeChildSemantics: true,
              radius: 22,
              child: SizedBox(
                width: 64,
                height: 48,
                child: Center(
                  child: AnimatedContainer(
                    duration: motion(context, 300),
                    width: 52,
                    height: 30,
                    decoration: BoxDecoration(color: on ? color : Dn.ink3, borderRadius: BorderRadius.circular(999)),
                    child: AnimatedAlign(
                      duration: motion(context, 320),
                      curve: const Cubic(0.3, 1.5, 0.5, 1),
                      alignment: on ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        margin: const EdgeInsets.all(3),
                        width: 24,
                        height: 24,
                        decoration: const BoxDecoration(color: Dn.text, shape: BoxShape.circle),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Ring extends CustomPainter {
  _Ring(this.value, this.color);
  final double value;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = (Offset.zero & size).deflate(4);
    canvas.drawArc(
      rect,
      0,
      math.pi * 2,
      false,
      Paint()
        ..color = Dn.ink3
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3,
    );
    if (value <= 0) return;
    canvas.drawArc(
      rect,
      -math.pi / 2,
      math.pi * 2 * value.clamp(0.0, 1.0),
      false,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3
        ..strokeCap = StrokeCap.round,
    );
  }

  @override
  bool shouldRepaint(_Ring old) => old.value != value || old.color != color;
}

class _TrackRow extends StatelessWidget {
  const _TrackRow({required this.number, required this.track, required this.current, required this.playing, required this.onPhone, required this.onTap});
  final int number;
  final Track track;
  final bool current;
  final bool playing;
  final bool onPhone;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tag = current ? (playing ? 'Playing' : 'Paused') : (onPhone ? 'On this phone' : (track.hasText ? 'Narrated · reads along' : 'Narrated'));
    return Press(
      onTap: onTap,
      label: '${track.title}, ${clock(Duration(seconds: track.seconds.round()))}, $tag. Play',
      excludeChildSemantics: true,
      radius: 0,
      scale: 0.99,
      child: AnimatedContainer(
        duration: motion(context, 250),
        constraints: const BoxConstraints(minHeight: 56),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: current ? Dn.violetSoft : Colors.transparent,
          border: const Border(bottom: BorderSide(color: Color(0x0FFFFFFF))),
        ),
        child: Row(
          children: [
            SizedBox(
              width: 28,
              child: Text(
                '$number'.padLeft(2, '0'),
                style: sans(12, weight: FontWeight.w700, color: current ? Dn.violet : Dn.text3, tabular: true),
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    track.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: sans(14, weight: FontWeight.w700, color: current ? Dn.violet : Dn.text),
                  ),
                  Text(tag, style: sans(11, color: current || onPhone ? Dn.violet : Dn.text3)),
                ],
              ),
            ),
            if (playing) ...[const EqBars(), const SizedBox(width: 10)],
            Text(
              clock(Duration(seconds: track.seconds.round())),
              style: sans(12, color: Dn.text3, tabular: true),
            ),
          ],
        ),
      ),
    );
  }
}
