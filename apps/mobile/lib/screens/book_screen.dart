import 'dart:async';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../main.dart';
import '../widgets.dart';
import 'author_screen.dart';
import 'manga_screen.dart';
import 'home_screen.dart' show openPlayer;

class BookScreen extends StatefulWidget {
  const BookScreen({super.key, required this.bookId});
  final String bookId;

  @override
  State<BookScreen> createState() => _BookScreenState();
}

class _BookScreenState extends State<BookScreen> {
  BookDetail? _detail;
  String? _loadError;
  bool _writingDigest = false;
  bool _wholeDescription = false;
  bool _wholeReception = false;
  bool _allReviews = false;
  // Reviews with spoilers the reader has chosen to see, by their place in the list.
  final _openSpoilers = <int>{};

  /// "Similar books", loaded after the rest of the page; null while loading, empty when none.
  List<Book>? _similar;
  final _notes = TextEditingController();
  double? _draggedProgress;

  /// The "Series" section, which the "Book 2 of 9" line under the title scrolls to.
  final _seriesKey = GlobalKey();

  Api get _api => AppScope.of(context).session.api!;

  @override
  void initState() {
    super.initState();
    // "Save notes" shows only while the notes differ from what is saved.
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

  Future<void> _change(Map<String, Object?> change) async {
    try {
      _show(await _api.updateShelf(widget.bookId, change));
    } catch (error) {
      if (mounted) reportError(context, error);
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

  Future<void> _listen() async {
    final scope = AppScope.of(context);
    try {
      await scope.player.open(_detail!, _api);
      if (mounted) openPlayer(context);
    } catch (error) {
      if (mounted) reportError(context, error);
    }
  }

  /// Opens the manga or comic reader; the page reached shows here when it closes.
  Future<void> _read() async {
    final detail = _detail!;
    await Navigator.of(context).push(
      MaterialPageRoute(fullscreenDialog: true, builder: (_) => MangaScreen(api: _api, book: detail.book, volume: detail.manga!)),
    );
    if (mounted) unawaited(_load());
  }

  Future<void> _download() async {
    try {
      await AppScope.of(context).downloads.downloadBook(_api, _detail!);
    } catch (error) {
      if (mounted) reportError(context, error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    final detail = _detail;
    return PageBars(
      child: Scaffold(
        body: SafeArea(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                child: Row(
                  children: [
                    RoundIconButton(BkIcons.back, tooltip: 'Back', onPressed: () => Navigator.of(context).maybePop()),
                    const Spacer(),
                    if (detail != null)
                      PopupMenuButton<String>(
                        tooltip: 'More actions',
                        position: PopupMenuPosition.under,
                        icon: BkIcon(BkIcons.more, color: c.text),
                        onSelected: (action) => action == 'remove' ? _change({'remove': true}) : _load(),
                        itemBuilder: (context) => [
                          const PopupMenuItem(value: 'refresh', child: Text('Refresh')),
                          if (detail.shelf != null)
                            PopupMenuItem(
                              value: 'remove',
                              child: Text('Remove from shelves', style: TextStyle(color: c.danger)),
                            ),
                        ],
                      ),
                  ],
                ),
              ),
              Expanded(
                child: detail == null
                    ? (_loadError == null ? const Center(child: CircularProgressIndicator()) : Problem(message: _loadError!, onRetry: _load))
                    : RefreshIndicator(onRefresh: _load, child: _content(detail)),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _content(BookDetail detail) {
    final c = Bk.of(context);
    final book = detail.book;
    // Every source the server found, the one with the most ratings first; else what the catalogue gave.
    final sources = _sources(detail);
    final best = sources.firstOrNull;
    final bestSource = best?.name;
    final meta = [?book.year, if (book.pageCount != null) '${book.pageCount} pages', ...book.categories.take(1)];
    final readAlong = detail.tracks.any((t) => t.hasText);
    final resumeAt = detail.tracks.where((t) => t.index == detail.start?.track).firstOrNull;
    final voice = detail.audio.voiceName;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 40),
      children: [
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Align(alignment: Alignment.topCenter, child: Cover(book, width: 124, radius: 5, shadow: true)),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Semantics(
                      header: true,
                      child: Text(
                        book.title,
                        style: serif(26, weight: FontWeight.w500, color: c.text, height: 1.15),
                      ),
                    ),
                    if (book.subtitle != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(book.subtitle!, style: sans(14, color: c.muted, height: 1.35)),
                      ),
                    if (detail.series != null)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: InkWell(
                          onTap: () {
                            final target = _seriesKey.currentContext;
                            if (target != null) Scrollable.ensureVisible(target, duration: const Duration(milliseconds: 300), curve: Curves.easeOut);
                          },
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            child: Text(detail.series!.line, style: sans(14, weight: FontWeight.w600, color: c.accent, height: 1.3)),
                          ),
                        ),
                      )
                    else
                      const SizedBox(height: 6),
                    _authors(book),
                    const SizedBox(height: 6),
                    if (meta.isNotEmpty) Text(meta.join(' · '), style: sans(13, color: c.muted, height: 1.4)),
                    const Spacer(),
                    const SizedBox(height: 12),
                    if (best == null)
                      Text('No ratings found.', style: sans(13, color: c.muted))
                    else
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.baseline,
                        textBaseline: TextBaseline.alphabetic,
                        children: [
                          Text(
                            ratingText(best.average),
                            style: serif(34, color: c.accent, height: 1).copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
                          ),
                          const SizedBox(width: 6),
                          Flexible(
                            child: Text('out of 5 on ${bestSource ?? 'the web'}', style: sans(13, color: c.muted)),
                          ),
                        ],
                      ),
                    if (detail.tracks.isNotEmpty) ...[const SizedBox(height: 6), const Align(alignment: Alignment.centerLeft, child: AudioChip(large: true))],
                  ],
                ),
              ),
            ],
          ),
        ),
        if (detail.tracks.isNotEmpty) ...[
          const SizedBox(height: 20),
          BkButton(label: readAlong ? 'Listen and read along' : 'Listen', icon: BkIcons.play, height: 54, onPressed: _listen),
          const SizedBox(height: 8),
          Text(
            [resumeAt != null ? 'Continues at ${resumeAt.title}' : 'Starts at ${detail.tracks.first.title}', if (voice != null) 'read by $voice'].join(' · '),
            textAlign: TextAlign.center,
            style: sans(13, color: c.muted),
          ),
        ],
        if (detail.manga != null) ...[
          SizedBox(height: detail.tracks.isEmpty ? 20 : 12),
          BkButton(
            label: 'Read',
            icon: BkIcons.pages,
            height: 54,
            kind: detail.tracks.isEmpty ? BkButtonKind.primary : BkButtonKind.secondary,
            onPressed: _read,
          ),
          const SizedBox(height: 8),
          Text(
            [
              detail.manga!.page > 1 ? 'Page ${detail.manga!.page} of ${detail.manga!.pages}' : plural(detail.manga!.pages, 'page'),
              detail.manga!.rightToLeft ? 'manga, right to left' : 'comic, left to right',
            ].join(' · '),
            textAlign: TextAlign.center,
            style: sans(13, color: c.muted),
          ),
        ],
        if (book.description != null && book.description!.trim().isNotEmpty) ...[const SizedBox(height: 28), _description(book.description!.trim())],
        if (detail.series != null) _series(detail.series!),
        if (sources.isNotEmpty) _ratings(sources),
        _digest(detail),
        if (detail.opinions?.reception != null) _critics(detail.opinions!.reception!),
        if (detail.opinions != null && detail.opinions!.reviews.isNotEmpty) _reviews(detail.opinions!),
        if (detail.opinions != null && (detail.opinions!.critics.isNotEmpty || detail.opinions!.bestseller != null)) _press(detail.opinions!),
        if (detail.opinions != null && detail.opinions!.discussions.isNotEmpty) _reddit(detail.opinions!.discussions),
        _shelf(detail),
        _audio(detail),
        if (_similar == null || _similar!.isNotEmpty) _similarBooks(),
      ],
    );
  }

  /// Books sharing this one's narrowest subjects or its author, not already on the shelves.
  Widget _similarBooks() {
    final c = Bk.of(context);
    final books = _similar;
    final line = MediaQuery.textScalerOf(context).scale(13) * 1.3;
    return _Section(
      title: 'Similar books',
      children: [
        if (books == null)
          Text('Finding books like this one…', style: sans(14, color: c.muted))
        else
          SizedBox(
            height: 144 + 6 + line + 2 + line + 4,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              clipBehavior: Clip.none,
              itemCount: books.length,
              separatorBuilder: (_, _) => const SizedBox(width: 12),
              itemBuilder: (context, i) {
                final book = books[i];
                return Semantics(
                  button: true,
                  label: '${book.title}, ${book.authorLine}',
                  child: InkWell(
                    borderRadius: BorderRadius.circular(4),
                    onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => BookScreen(bookId: book.id))),
                    child: SizedBox(
                      width: 96,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Cover(book, width: 96),
                          const SizedBox(height: 6),
                          Text(book.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: sans(13, weight: FontWeight.w600, color: c.text, height: 1.3)),
                          const SizedBox(height: 2),
                          Text(book.authorLine, maxLines: 1, overflow: TextOverflow.ellipsis, style: sans(13, color: c.muted, height: 1.3)),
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

  void _openAuthor(String name) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => AuthorScreen(nameOrKey: name, bookId: widget.bookId)));
  }

  /// The author names, each opening the author's screen.
  Widget _authors(Book book) {
    final c = Bk.of(context);
    if (book.authors.isEmpty) return Text(book.authorLine, style: sans(16, color: c.text));
    return Wrap(
      children: [
        for (final (i, name) in book.authors.indexed)
          Semantics(
            link: true,
            label: 'About $name',
            excludeSemantics: true,
            child: InkWell(
              onTap: () => _openAuthor(name),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: name,
                        style: sans(16, color: c.text).copyWith(decoration: TextDecoration.underline, decorationColor: c.border, decorationThickness: 1.5),
                      ),
                      if (i < book.authors.length - 1) TextSpan(text: ', ', style: sans(16, color: c.text)),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }

  /// The books of the series in reading order: which are on the shelves, and which to read next.
  Widget _series(SeriesInfo series) {
    final c = Bk.of(context);
    final finished = series.books.where((b) => b.status == 'read').length;
    final line = MediaQuery.textScalerOf(context).scale(13) * 1.3;
    final chip = MediaQuery.textScalerOf(context).scale(22);
    return _Section(
      key: _seriesKey,
      title: 'Series',
      gap: 6,
      children: [
        Text(
          [
            series.numbered ? '${series.name}: ${plural(series.total, 'book')} in reading order' : '${series.name}: in order of publication',
            if (finished > 0) 'you have finished $finished',
          ].join(', '),
          style: sans(13, color: c.muted, height: 1.45),
        ),
        const SizedBox(height: 14),
        SizedBox(
          height: 144 + 8 + line + 2 + line * 2 + 4 + line + 8 + chip,
          child: ListView.separated(
            // The row runs to the screen's edges, with its first cover in line with the text.
            clipBehavior: Clip.none,
            scrollDirection: Axis.horizontal,
            itemCount: series.books.length,
            separatorBuilder: (_, _) => const SizedBox(width: 12),
            itemBuilder: (context, i) {
              final member = series.books[i];
              return _SeriesCover(
                member,
                numbered: series.numbered,
                nextLabel: series.nextLabel,
                onTap: member.id == null || member.current
                    ? null
                    : () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => BookScreen(bookId: member.id!))),
              );
            },
          ),
        ),
        if (series.url != null)
          InkWell(
            onTap: () => launchUrl(Uri.parse(series.url!), mode: LaunchMode.externalApplication),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Text('From ${series.sourceName}. Tap to open it.', style: sans(13, color: c.muted, height: 1.4)),
            ),
          ),
      ],
    );
  }

  Widget _description(String text) {
    final c = Bk.of(context);
    final long = text.length > 260;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          text,
          maxLines: long && !_wholeDescription ? 5 : null,
          overflow: long && !_wholeDescription ? TextOverflow.ellipsis : null,
          style: serif(16, color: c.prose, height: 1.6),
        ),
        if (long)
          TextButton(
            style: TextButton.styleFrom(
              minimumSize: const Size(44, 44),
              padding: EdgeInsets.zero,
              foregroundColor: c.accent,
              textStyle: sans(14, weight: FontWeight.w600),
            ),
            onPressed: () => setState(() => _wholeDescription = !_wholeDescription),
            child: Text(_wholeDescription ? 'Show less' : 'Read the full description'),
          ),
      ],
    );
  }

  List<({String name, double average, int count, String? url})> _sources(BookDetail detail) {
    final found = detail.opinions?.ratings ?? [];
    if (found.isNotEmpty) return [for (final r in found) (name: r.name, average: r.average, count: r.count, url: r.url)];
    final entries = detail.book.ratings.entries.toList()..sort((a, b) => b.value.count.compareTo(a.value.count));
    return [for (final e in entries) (name: ratingSourceNames[e.key] ?? e.key, average: e.value.average, count: e.value.count, url: null)];
  }

  Widget _ratings(List<({String name, double average, int count, String? url})> sources) {
    final c = Bk.of(context);
    final readers = _detail?.opinions;
    return _Section(
      title: 'Ratings by source',
      gap: 14,
      children: [
        for (final (i, source) in sources.indexed)
          Padding(
            padding: EdgeInsets.only(top: i == 0 ? 0 : 12),
            child: Semantics(
              label: '${source.name}: ${ratingText(source.average)} out of 5, ${plural(source.count, 'rating')}',
              excludeSemantics: true,
              child: Row(
                children: [
                  SizedBox(
                    width: 112,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          source.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: sans(15, weight: FontWeight.w600, color: c.text),
                        ),
                        const SizedBox(height: 1),
                        Text('${countText(source.count)} ${source.count == 1 ? 'rating' : 'ratings'}', style: sans(12, color: c.muted)),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(child: ThinBar(source.average / 5)),
                  const SizedBox(width: 12),
                  SizedBox(
                    width: 40,
                    child: Text(
                      ratingText(source.average),
                      textAlign: TextAlign.right,
                      style: sans(16, weight: FontWeight.w700, color: c.text, tabular: true),
                    ),
                  ),
                ],
              ),
            ),
          ),
        if (readers?.wantToRead != null)
          Padding(
            padding: const EdgeInsets.only(top: 16),
            child: Text(
              'On Open Library, ${countText(readers!.wantToRead!)} readers want to read it and ${countText(readers.read ?? 0)} have read it.',
              style: sans(13, color: c.muted, height: 1.45),
            ),
          ),
      ],
    );
  }

  /// The reception section of the book's Wikipedia article.
  Widget _critics(Reception reception) {
    final c = Bk.of(context);
    final shown = _wholeReception ? reception.paragraphs : reception.paragraphs.take(2).toList();
    return _Section(
      title: 'What critics said',
      children: [
        for (final (i, paragraph) in shown.indexed) ...[
          if (i > 0) const SizedBox(height: 12),
          if (paragraph.heading != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(paragraph.heading!, style: sans(15, weight: FontWeight.w600, color: c.text)),
            ),
          Text(paragraph.text, style: serif(16, color: c.prose, height: 1.6)),
        ],
        if (reception.paragraphs.length > 2)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              style: TextButton.styleFrom(minimumSize: const Size(44, 44), padding: EdgeInsets.zero, foregroundColor: c.accent, textStyle: sans(14, weight: FontWeight.w600)),
              onPressed: () => setState(() => _wholeReception = !_wholeReception),
              child: Text(_wholeReception ? 'Show less' : 'Read all of it'),
            ),
          ),
        const SizedBox(height: 4),
        InkWell(
          onTap: () => launchUrl(Uri.parse(reception.url), mode: LaunchMode.externalApplication),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Text(
              'From the Wikipedia article “${reception.article}”, under the CC BY-SA licence. Tap to open it.',
              style: sans(13, color: c.muted, height: 1.4),
            ),
          ),
        ),
      ],
    );
  }

  /// Reviews written by readers.
  Widget _reviews(Opinions opinions) {
    final c = Bk.of(context);
    final shown = _allReviews ? opinions.reviews : opinions.reviews.take(3).toList();
    final more = opinions.reviews.length - 3;
    return _Section(
      title: 'Reader reviews',
      children: [
        for (final (i, review) in shown.indexed) ...[
          if (i > 0) const SizedBox(height: 12),
          _Card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (review.rating != null)
                  Semantics(
                    label: '${review.rating} out of 5 stars',
                    excludeSemantics: true,
                    child: Row(
                      children: [
                        for (var n = 1; n <= 5; n++) BkIcon(n <= review.rating! ? BkIcons.star : BkIcons.starOff, size: 16, color: c.accent),
                      ],
                    ),
                  ),
                if (review.title != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(review.title!, style: sans(15, weight: FontWeight.w600, color: c.text)),
                  ),
                const SizedBox(height: 6),
                if (review.spoiler && !_openSpoilers.contains(i))
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      style: TextButton.styleFrom(
                        minimumSize: const Size(44, 44),
                        padding: EdgeInsets.zero,
                        foregroundColor: c.accent,
                        textStyle: sans(14, weight: FontWeight.w600),
                      ),
                      onPressed: () => setState(() => _openSpoilers.add(i)),
                      icon: BkIcon(BkIcons.down, size: 16, color: c.accent),
                      label: const Text('Contains spoilers. Show the review'),
                    ),
                  )
                else
                  Text(review.text, style: serif(15, color: c.prose, height: 1.6)),
                const SizedBox(height: 8),
                Text(
                  [review.author, if (review.sourceName.isNotEmpty) 'on ${review.sourceName}', if (review.date != null) '${review.date!.year}'].join(' · '),
                  style: sans(12, color: c.muted),
                ),
              ],
            ),
          ),
        ],
        if (more > 0)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              style: TextButton.styleFrom(minimumSize: const Size(44, 44), padding: EdgeInsets.zero, foregroundColor: c.accent, textStyle: sans(14, weight: FontWeight.w600)),
              onPressed: () => setState(() => _allReviews = !_allReviews),
              child: Text(_allReviews ? 'Show fewer reviews' : 'Show $more more ${more == 1 ? 'review' : 'reviews'}'),
            ),
          ),
        // Older servers name only Apple's page.
        for (final link in opinions.reviewLinks.isNotEmpty
            ? opinions.reviewLinks
            : [if (opinions.reviewsUrl != null) (name: 'Apple Books', url: opinions.reviewsUrl!)])
          InkWell(
            onTap: () => launchUrl(Uri.parse(link.url), mode: LaunchMode.externalApplication),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Text('Written by readers on ${link.name}, most helpful first. Tap to open it.', style: sans(13, color: c.muted, height: 1.4)),
            ),
          ),
      ],
    );
  }

  /// The New York Times's reviews and its best-seller run.
  Widget _press(Opinions opinions) {
    final c = Bk.of(context);
    final run = opinions.bestseller;
    return _Section(
      title: 'From the press',
      children: [
        if (run != null)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            margin: EdgeInsets.only(bottom: opinions.critics.isEmpty ? 0 : 12),
            decoration: BoxDecoration(color: c.surface2, borderRadius: BorderRadius.circular(14)),
            child: Text(
              [
                'On The New York Times best-seller list for ${plural(run.weeks, 'week')}, reaching No. ${run.bestRank}',
                if (run.lists.isNotEmpty) ' on ${run.lists.join(' and ')}',
                if (run.firstDate != null) ', first listed ${_shortDate(run.firstDate!)}',
                '.',
              ].join(),
              style: sans(14, color: c.prose, height: 1.45),
            ),
          ),
        for (final (i, review) in opinions.critics.indexed) ...[
          if (i > 0) const SizedBox(height: 12),
          _Card(
            child: InkWell(
              onTap: () => launchUrl(Uri.parse(review.url), mode: LaunchMode.externalApplication),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(review.headline, style: sans(15, weight: FontWeight.w600, color: c.text)),
                  if (review.summary != null) ...[
                    const SizedBox(height: 6),
                    Text(review.summary!, style: serif(15, color: c.prose, height: 1.6)),
                  ],
                  const SizedBox(height: 8),
                  Text(
                    [review.sourceName, if (review.date != null) _shortDate(review.date!), 'Tap to read it'].join(' · '),
                    style: sans(12, color: c.muted),
                  ),
                ],
              ),
            ),
          ),
        ],
        InkWell(
          onTap: () => launchUrl(Uri.parse('https://developer.nytimes.com'), mode: LaunchMode.externalApplication),
          child: Padding(
            padding: const EdgeInsets.only(top: 12, bottom: 8),
            child: Text('Data provided by The New York Times.', style: sans(13, color: c.muted, height: 1.4)),
          ),
        ),
      ],
    );
  }

  /// Reddit threads about the book, with a couple of their top comments.
  Widget _reddit(List<Discussion> threads) {
    final c = Bk.of(context);
    return _Section(
      title: 'Talked about on Reddit',
      children: [
        for (final (i, thread) in threads.indexed) ...[
          if (i > 0) const SizedBox(height: 12),
          _Card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                InkWell(
                  onTap: () => launchUrl(Uri.parse(thread.url), mode: LaunchMode.externalApplication),
                  child: Text(thread.title, style: sans(15, weight: FontWeight.w600, color: c.text, height: 1.35)),
                ),
                const SizedBox(height: 4),
                Text(
                  [
                    'r/${thread.subreddit}',
                    '${countText(thread.score)} ${thread.score == 1 ? 'point' : 'points'}',
                    '${countText(thread.comments)} ${thread.comments == 1 ? 'comment' : 'comments'}',
                    if (thread.date != null) _shortDate(thread.date!),
                  ].join(' · '),
                  style: sans(12, color: c.muted),
                ),
                for (final quote in thread.quotes)
                  Container(
                    margin: const EdgeInsets.only(top: 12),
                    padding: const EdgeInsets.only(left: 12),
                    decoration: BoxDecoration(
                      border: Border(left: BorderSide(color: c.border, width: 2)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(quote.text, style: serif(15, color: c.prose, height: 1.55)),
                        const SizedBox(height: 4),
                        Text('u/${quote.author} · ${countText(quote.score)} ${quote.score == 1 ? 'point' : 'points'}', style: sans(12, color: c.muted)),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text(
            'Threads in Reddit’s book communities that name the book, the most talked-about first. Tap a thread to open it.',
            style: sans(13, color: c.muted, height: 1.4),
          ),
        ),
      ],
    );
  }

  Widget _digest(BookDetail detail) {
    final c = Bk.of(context);
    final digest = detail.digest;
    Widget points(String heading, Color color, List<String> items) => Padding(
      padding: const EdgeInsets.only(top: 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Caps(heading, color: color),
          for (final point in items)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: 18,
                    child: Text('•', style: serif(16, color: c.prose, height: 1.5)),
                  ),
                  Expanded(
                    child: Text(point, style: serif(16, color: c.prose, height: 1.5)),
                  ),
                ],
              ),
            ),
        ],
      ),
    );

    return _Section(
      title: 'Review digest',
      gap: 4,
      children: [
        Text(
          digest != null
              ? 'Written by Claude from ${digest.sources.isEmpty ? 'reviews on the web' : plural(digest.sources.length, 'source')}. It can be wrong; open the sources for the full reviews.'
              : detail.digestAvailable
              ? 'Claude searches the web for reviews of this book and writes a short summary with links to its sources.'
              : 'Add a Claude API key in the Bookly web app (Admin) to get a summary of this book’s reviews.',
          style: sans(13, color: c.muted, height: 1.45),
        ),
        if (digest != null) ...[
          if (digest.summary.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: Text(digest.summary, style: serif(16, color: c.prose, height: 1.5)),
            ),
          if (digest.praise.isNotEmpty) points('What readers praise', c.accent, digest.praise),
          if (digest.complaints.isNotEmpty) points('What readers criticise', c.muted, digest.complaints),
          if (digest.bestFor.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 18),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                decoration: BoxDecoration(
                  color: c.surface,
                  borderRadius: BorderRadius.circular(14),
                  border: c.dark ? null : Border.all(color: c.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Caps('Who it is for'),
                    const SizedBox(height: 8),
                    Text(digest.bestFor, style: serif(16, color: c.text, height: 1.5)),
                  ],
                ),
              ),
            ),
          if (digest.sources.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Caps('Sources'),
                  const SizedBox(height: 2),
                  for (final source in digest.sources)
                    InkWell(
                      onTap: () => launchUrl(Uri.parse(source.url), mode: LaunchMode.externalApplication),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: 44),
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: Text(
                            source.title,
                            style: sans(15, weight: FontWeight.w600, color: c.accent, height: 1.35),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
        ],
        if (detail.digestAvailable) ...[
          const SizedBox(height: 16),
          BkButton(
            kind: BkButtonKind.secondary,
            height: 48,
            label: _writingDigest ? 'Reading reviews… about a minute' : (digest == null ? 'Summarise reviews' : 'Write the digest again'),
            leading: _writingDigest ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : null,
            onPressed: _writingDigest ? null : _writeDigest,
          ),
        ],
      ],
    );
  }

  Widget _shelf(BookDetail detail) {
    final c = Bk.of(context);
    final shelf = detail.shelf;
    final progress = (_draggedProgress ?? shelf?.progress ?? 0).clamp(0.0, 1.0);
    final label = sans(14, weight: FontWeight.w600, color: c.text);
    return _Section(
      title: 'My shelf',
      gap: 18,
      children: [
        Segmented<String>(
          choices: const [('want', 'Want to read'), ('reading', 'Reading'), ('read', 'Finished')],
          selected: shelf == null || shelf.status == 'library' ? null : shelf.status,
          onSelected: (status) => _change({'status': status}),
        ),
        if (shelf == null)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text('Pick a shelf to keep this book, your progress, a rating and notes.', style: sans(13, color: c.muted, height: 1.45)),
          )
        else ...[
          if (shelf.owned)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Row(
                children: [
                  const PlayBooksChip(),
                  const SizedBox(width: 8),
                  Flexible(
                    child: Text('In your Google Play Books library.', style: sans(13, color: c.muted)),
                  ),
                ],
              ),
            ),
          const SizedBox(height: 18),
          Row(
            children: [
              Expanded(child: Text('Progress', style: label)),
              Text('${(progress * 100).round()}%', style: sans(14, color: c.muted, tabular: true)),
            ],
          ),
          SliderTheme(
            data: SliderThemeData(
              trackHeight: 6,
              activeTrackColor: c.accent,
              inactiveTrackColor: c.track,
              thumbColor: c.accent,
              overlayColor: c.accent.withValues(alpha: 0.16),
              trackShape: const RoundedRectSliderTrackShape(),
              thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 8, elevation: 0, pressedElevation: 0),
              overlayShape: const RoundSliderOverlayShape(overlayRadius: 18),
            ),
            child: Slider(
              padding: const EdgeInsets.symmetric(vertical: 12),
              value: progress,
              semanticFormatterCallback: (v) => '${(v * 100).round()} percent read',
              onChanged: (v) => setState(() => _draggedProgress = v),
              onChangeEnd: (v) => _change({'progress': (v * 100).round() / 100}),
            ),
          ),
          Text(
            detail.tracks.isEmpty ? 'Drag to set how far you have read.' : 'Follows the audiobook. Drag to set it by hand.',
            style: sans(13, color: c.muted),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(child: Text('My rating', style: label)),
              for (var n = 1; n <= 5; n++)
                RoundIconButton(
                  (shelf.myRating ?? 0) >= n ? BkIcons.star : BkIcons.starOff,
                  iconSize: 26,
                  color: (shelf.myRating ?? 0) >= n ? c.accent : c.muted,
                  tooltip: 'Rate $n star${n == 1 ? '' : 's'}${shelf.myRating == n ? ', current rating' : ''}',
                  // Tapping the current rating again clears it.
                  onPressed: () => _change({'rating': shelf.myRating == n ? 0 : n}),
                ),
            ],
          ),
          const SizedBox(height: 14),
          Text('Notes', style: label),
          const SizedBox(height: 8),
          TextField(
            controller: _notes,
            minLines: 3,
            maxLines: 8,
            textCapitalization: TextCapitalization.sentences,
            style: serif(16, color: c.text, height: 1.5),
            decoration: InputDecoration(
              hintText: 'What you want to remember about this book',
              hintStyle: serif(16, color: c.muted, height: 1.5),
              contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            ),
          ),
          if (_notes.text != (shelf.notes ?? '')) ...[
            const SizedBox(height: 10),
            BkButton(label: 'Save notes', kind: BkButtonKind.secondary, height: 48, onPressed: () => _change({'notes': _notes.text})),
          ],
        ],
      ],
    );
  }

  Widget _audio(BookDetail detail) {
    final c = Bk.of(context);
    final audio = detail.audio;
    final downloads = AppScope.of(context).downloads;
    final tracks = detail.tracks;
    if (audio.state == 'none' && tracks.isEmpty) {
      return _Section(
        title: 'Audiobook',
        gap: 16,
        children: [
          _Card(
            child: Text(
              'There is no audiobook for this book yet. Upload its EPUB in the web app and pick a voice to have it narrated.',
              style: sans(14, color: c.prose, height: 1.45),
            ),
          ),
        ],
      );
    }
    final voice = audio.voiceName;
    final total = audio.tracksTotal > tracks.length ? audio.tracksTotal : tracks.length;
    final seconds = tracks.fold<double>(0, (sum, t) => sum + t.seconds);
    final summary = tracks.isEmpty
        ? 'No chapters ready yet'
        : tracks.length >= total
        ? '${plural(tracks.length, 'chapter')} · ${spokenLength(seconds)} · all chapters ready'
        : '${tracks.length} of $total chapters ready · ${spokenLength(seconds)}';

    return ListenableBuilder(
      listenable: downloads,
      builder: (context, _) {
        final saved = downloads.count(detail.book.id, tracks);
        final progress = downloads.inProgress[detail.book.id];
        return _Section(
          title: 'Audiobook',
          gap: 16,
          children: [
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(color: c.surface2, shape: BoxShape.circle),
                  alignment: Alignment.center,
                  child: BkIcon(BkIcons.mic, size: 22, color: c.accent),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        voice == null ? 'Narrated on your server' : 'Read by $voice',
                        style: sans(15, weight: FontWeight.w600, color: c.text),
                      ),
                      const SizedBox(height: 2),
                      Text(summary, style: sans(13, color: c.muted, height: 1.35)),
                    ],
                  ),
                ),
              ],
            ),
            if (audio.narrating) ...[
              const SizedBox(height: 16),
              _Card(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.baseline,
                      textBaseline: TextBaseline.alphabetic,
                      children: [
                        Expanded(
                          child: Text(
                            audio.state == 'queued' ? 'Waiting to be narrated' : 'Narrating chapter ${(audio.tracksReady + 1).clamp(1, total)} of $total',
                            style: sans(15, weight: FontWeight.w600, color: c.text),
                          ),
                        ),
                        Text(
                          '${audio.percent}%',
                          style: sans(14, weight: FontWeight.w700, color: c.accent, tabular: true),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    ThinBar(audio.percent / 100, track: c.dark ? c.surface2 : c.track),
                    const SizedBox(height: 12),
                    Text(
                      [
                        '${voice ?? 'The narrator'} is recording this book on your server.',
                        if (audio.minutesLeft != null)
                          'About ${audio.minutesLeft! >= 90 ? '${(audio.minutesLeft! / 60).round()} hours' : '${audio.minutesLeft} min'} to go.',
                        if (tracks.isNotEmpty) 'You can start with the chapters that are ready.',
                      ].join(' '),
                      style: sans(13, color: c.muted, height: 1.45),
                    ),
                  ],
                ),
              ),
            ] else if (audio.state == 'failed') ...[
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                decoration: BoxDecoration(
                  color: c.errorBg,
                  border: Border.all(color: c.errorBorder),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text('Narration stopped: ${audio.error ?? 'unknown error'}', style: sans(14, color: c.danger, height: 1.45)),
              ),
            ],
            if (tracks.isNotEmpty) ...[
              const SizedBox(height: 16),
              BkButton(
                label: audio.narrating && tracks.length > 1 ? 'Listen to chapters 1 to ${tracks.length}' : 'Listen',
                icon: BkIcons.headphones,
                onPressed: _listen,
              ),
              const SizedBox(height: 10),
              if (progress != null) ...[
                BkButton(
                  kind: BkButtonKind.secondary,
                  label: 'Cancel download · ${(progress * 100).round()}%',
                  icon: BkIcons.x,
                  onPressed: () => downloads.cancel(detail.book.id),
                ),
                const SizedBox(height: 10),
                ThinBar(progress, height: 4),
              ] else if (saved < tracks.length)
                BkButton(
                  kind: BkButtonKind.secondary,
                  label: saved == 0 ? 'Download for offline' : 'Download ${plural(tracks.length - saved, 'more chapter')}',
                  icon: BkIcons.download,
                  onPressed: _download,
                )
              else
                BkButton(kind: BkButtonKind.secondary, label: 'Remove download', icon: BkIcons.trash, onPressed: () => downloads.removeBook(detail.book.id)),
              if (saved > 0 && progress == null)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      BkIcon(BkIcons.check, size: 14, color: c.muted),
                      const SizedBox(width: 5),
                      Flexible(
                        child: Text(
                          '${saved == tracks.length ? 'Saved on this phone' : '$saved of ${tracks.length} chapters on this phone'} · ${fileSize(downloads.bytes(detail.book.id))}',
                          style: sans(13, color: c.muted),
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
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/// "4 Dec 2026", as the web app writes dates.
String _shortDate(DateTime date) => '${date.day} ${_months[date.month - 1]} ${date.year}';

/// A part of the book's page: a rule, a title in the reading face, then its content.
class _Section extends StatelessWidget {
  const _Section({super.key, required this.title, required this.children, this.gap = 14});
  final String title;
  final List<Widget> children;

  /// Space between the title and the content.
  final double gap;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return Container(
      margin: const EdgeInsets.only(top: 28),
      padding: const EdgeInsets.only(top: 24),
      decoration: BoxDecoration(
        border: Border(top: BorderSide(color: c.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            header: true,
            child: Text(
              title,
              style: serif(22, weight: FontWeight.w500, color: c.text, height: 1.25),
            ),
          ),
          SizedBox(height: gap),
          ...children,
        ],
      ),
    );
  }
}

/// A book in the series row: cover, its number, title, year and rating, and a mark for this book, its shelf, or "Read next".
class _SeriesCover extends StatelessWidget {
  const _SeriesCover(this.member, {required this.numbered, required this.nextLabel, required this.onTap});
  final SeriesBook member;
  final bool numbered;
  final String? nextLabel;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    final book = member.book;
    final rating = book.bestRating;
    final status = member.status;
    final Widget? mark = member.current
        ? const _Mark('This book')
        : member.next && nextLabel != null
        ? _Mark(nextLabel!, accent: true)
        : status == 'read'
        ? const TickChip('Finished')
        : status == 'reading'
        ? const _Mark('Reading', accent: true)
        : status == 'want'
        ? const _Mark('Want to read')
        : status == 'library'
        ? const _Mark('In library')
        : null;
    return Semantics(
      button: onTap != null,
      label: [
        if (numbered && member.position != null) 'Book ${member.position}',
        book.title,
        if (member.current) 'this book',
        if (member.next && nextLabel != null) nextLabel!,
        if (status != null) shelfNames[status] ?? status,
      ].join(', '),
      excludeSemantics: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(4),
        child: SizedBox(
          width: 96,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                decoration: member.next
                    ? BoxDecoration(
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(color: c.accent, width: 2),
                      )
                    : null,
                padding: member.next ? const EdgeInsets.all(2) : const EdgeInsets.all(4),
                child: Opacity(opacity: member.id == null ? 0.8 : 1, child: Cover(book, width: 88)),
              ),
              const SizedBox(height: 4),
              Text(
                numbered && member.position != null ? 'BOOK ${member.position}' : (book.year ?? ''),
                maxLines: 1,
                style: sans(11, weight: FontWeight.w600, color: c.muted, height: 1.3).copyWith(letterSpacing: 0.9),
              ),
              const SizedBox(height: 2),
              Text(book.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: sans(13, weight: FontWeight.w600, color: c.text, height: 1.3)),
              const SizedBox(height: 4),
              Row(
                children: [
                  if (numbered && book.year != null) ...[Text(book.year!, style: sans(13, color: c.muted, height: 1.3)), const SizedBox(width: 6)],
                  if (rating != null) StarRating(rating),
                ],
              ),
              const SizedBox(height: 8),
              ?mark,
            ],
          ),
        ),
      ),
    );
  }
}

/// A small pill: plain, or in the accent for the book to read next.
class _Mark extends StatelessWidget {
  const _Mark(this.label, {this.accent = false});
  final String label;
  final bool accent;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return Container(
      height: 22,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      alignment: Alignment.center,
      decoration: BoxDecoration(color: accent ? c.accent : c.surface2, borderRadius: BorderRadius.circular(11)),
      child: Text(
        label,
        maxLines: 1,
        style: sans(12, weight: FontWeight.w600, color: accent ? c.onAccent : c.text, height: 1),
      ),
    );
  }
}

class _Card extends StatelessWidget {
  const _Card({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: c.border),
      ),
      child: child,
    );
  }
}
