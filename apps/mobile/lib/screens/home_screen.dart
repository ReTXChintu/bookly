import 'dart:async';
import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import '../api.dart';
import '../main.dart';
import '../palette.dart';
import '../stores.dart';
import '../updates.dart';
import '../widgets.dart';
import 'book_screen.dart';
import 'feed_widgets.dart';
import 'manga_screen.dart';
import 'shell.dart' show openPlayer;

/// Opens a book's screen in the current tab. The shelves are read again when it closes, as the book may have moved.
Future<void> openBook(BuildContext context, Book book, {Object? heroTag}) async {
  final stores = Stores.of(context);
  await Navigator.of(context).push(pageRoute(context, BookScreen(bookId: book.id, initial: book, heroTag: heroTag)));
  await stores.shelf.load();
}

/// Opens the manga reader for a volume read on this phone, with the page the server last heard of.
Future<void> openMangaRecord(BuildContext context, MangaRecord record) async {
  final scope = AppScope.of(context);
  final stores = Stores.of(context);
  final api = scope.session.api;
  if (api == null) return;
  var volume = record.volume;
  var book = record.book;
  try {
    final detail = await api.book(record.book.id);
    if (detail.manga != null) {
      volume = detail.manga!;
      book = detail.book;
    }
  } catch (_) {
    // Offline or slow: open at the page remembered on this phone.
  }
  if (!context.mounted) return;
  await Navigator.of(context, rootNavigator: true).push(pageRoute(context, MangaScreen(api: api, book: book, volume: volume, manga: stores.manga)));
}

/// Home: a greeting, what is being listened to and read, the shelves, and the endless "For you" feed.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.scrollToTop});
  final ValueNotifier<int> scrollToTop;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _scroll = ScrollController();
  final _forYou = GlobalKey();
  bool _checking = false;
  FeedStore? _feed;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_nearEnd);
    widget.scrollToTop.addListener(_toTop);
  }

  @override
  void dispose() {
    widget.scrollToTop.removeListener(_toTop);
    _scroll.dispose();
    super.dispose();
  }

  void _toTop() {
    if (!_scroll.hasClients) return;
    if (calm(context)) {
      _scroll.jumpTo(0);
    } else {
      _scroll.animateTo(0, duration: const Duration(milliseconds: 600), curve: easeOut);
    }
  }

  /// The feed loads its next page as the reader comes within a screen or so of its end.
  void _nearEnd() {
    final feed = _feed;
    if (!_scroll.hasClients || feed == null) return;
    if (_scroll.position.extentAfter < 1200 && !feed.loading && !feed.failed && !feed.stalled) feed.loadMore();
  }

  /// After a page arrives: if it still does not reach past the screen, fetch another.
  void _checkAfterLayout() {
    if (_checking) return;
    _checking = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _checking = false;
      if (mounted) _nearEnd();
    });
  }

  Future<void> _refresh() async {
    final stores = Stores.of(context);
    await Future.wait([stores.shelf.load(), stores.feed.refresh()]);
  }

  Future<void> _pickGenre(String genre) async {
    final feed = Stores.of(context).feed;
    // Keep the chips in view: the feed under them starts again.
    final target = _forYou.currentContext;
    if (target != null && _scroll.hasClients) {
      final box = target.findRenderObject() as RenderBox?;
      final viewport = RenderAbstractViewport.maybeOf(box);
      if (box != null && viewport != null) {
        final top = viewport.getOffsetToReveal(box, 0).offset;
        if (_scroll.offset > top) _scroll.jumpTo(top);
      }
    }
    await feed.pickGenre(genre);
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final stores = Stores.of(context);
    return ListenableBuilder(
      listenable: Listenable.merge([stores.shelf, stores.feed, stores.manga, scope.player]),
      builder: (context, _) {
        final shelf = stores.shelf;
        final feed = stores.feed;
        _feed = feed;
        if (shelf.error is ApiException && (shelf.error as ApiException).signedOut) {
          WidgetsBinding.instance.addPostFrameCallback((_) => scope.session.signOut());
        }
        _checkAfterLayout();
        final rows = layoutFeed(feed);
        final bottom = MediaQuery.paddingOf(context).bottom;
        return SafeArea(
          bottom: false,
          child: RefreshIndicator(
            onRefresh: _refresh,
            color: Dn.gold,
            backgroundColor: Dn.ink2,
            child: CustomScrollView(
              controller: _scroll,
              physics: const AlwaysScrollableScrollPhysics(),
              slivers: [
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  sliver: SliverList.list(
                    children: [
                      _TopBar(stores: stores),
                      const UpdateBanner(),
                      const SizedBox(height: 10),
                      const Rise(child: _Greeting()),
                      ..._shelfPart(context, stores),
                      const SizedBox(height: 18),
                      Rise(
                        index: 7,
                        child: KeyedSubtree(
                          key: _forYou,
                          child: _ForYouHeader(feed: feed),
                        ),
                      ),
                      // Always there, one line tall, so a new liked genre never shifts the feed under the reader's finger.
                      const SizedBox(height: 12),
                      Rise(index: 8, child: _Taste(liked: feed.liked)),
                    ],
                  ),
                ),
                SliverPersistentHeader(
                  pinned: true,
                  delegate: _GenreChips(feed: feed, onPick: _pickGenre),
                ),
                SliverPadding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  sliver: SliverList.builder(
                    itemCount: rows.length,
                    itemBuilder: (context, i) => FeedRowView(row: rows[i], feed: feed),
                  ),
                ),
                SliverPadding(
                  padding: EdgeInsets.fromLTRB(16, 12, 16, bottom + 16),
                  sliver: SliverList.list(
                    children: [
                      if (feed.failed)
                        Panel(
                          border: const Color(0x4DFF7A6B),
                          padding: const EdgeInsets.all(14),
                          child: Row(
                            children: [
                              Expanded(
                                child: Text('The picks could not load. Check the connection and try again.', style: sans(13, color: Dn.text2, height: 1.4)),
                              ),
                              const SizedBox(width: 12),
                              PillButton(label: 'Try again', height: 44, expand: false, fontSize: 13, onTap: () => feed.loadMore(manual: true)),
                            ],
                          ),
                        )
                      else if (feed.loading)
                        const FeedSkeletons(),
                      const SizedBox(height: 18),
                      _Sentinel(feed: feed),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  List<Widget> _shelfPart(BuildContext context, Stores stores) {
    final shelf = stores.shelf;
    final books = shelf.books;
    if (books == null) {
      if (shelf.error != null) {
        return [
          const SizedBox(height: 22),
          Panel(
            child: Column(
              children: [
                Text(
                  '${shelf.error}',
                  textAlign: TextAlign.center,
                  style: sans(14, color: Dn.text2, height: 1.5),
                ),
                const SizedBox(height: 4),
                Text(
                  'Books you downloaded are in Library.',
                  textAlign: TextAlign.center,
                  style: sans(12, color: Dn.text3),
                ),
                const SizedBox(height: 12),
                PillButton(label: 'Try again', height: 44, expand: false, onTap: shelf.load),
              ],
            ),
          ),
        ];
      }
      return [
        const SizedBox(height: 22),
        Panel(
          child: Row(
            children: [
              const Skeleton(width: 108, height: 162, radius: 10),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: const [
                    Skeleton(width: 110, height: 10),
                    SizedBox(height: 12),
                    Skeleton(height: 20, widthFactor: 0.8),
                    SizedBox(height: 10),
                    Skeleton(height: 12, widthFactor: 0.5),
                    SizedBox(height: 40),
                    Skeleton(height: 5, widthFactor: 1),
                  ],
                ),
              ),
            ],
          ),
        ),
      ];
    }
    final player = AppScope.of(context).player;
    final listening = shelf.listening;
    final heroBook = player.book != null ? (books.where((b) => b.book.id == player.book!.id).firstOrNull) : listening;
    final showHero = player.book != null || listening != null;
    final reading = [
      for (final b in shelf.on('reading'))
        if (!showHero || b.book.id != (player.book?.id ?? listening?.book.id)) b,
    ];
    final manga = stores.manga.latest;
    var i = 1;
    return [
      if (showHero) ...[
        const SizedBox(height: 22),
        Rise(
          index: i++,
          child: _ContinueListening(entry: heroBook, detail: shelf.heroDetail),
        ),
      ],
      for (final b in reading) ...[
        const SizedBox(height: 14),
        Rise(
          index: i++,
          child: _ReadingCard(entry: b),
        ),
      ],
      if (manga != null) ...[
        const SizedBox(height: 14),
        Rise(
          index: i++,
          child: _MangaCard(record: manga),
        ),
      ],
      if (books.isEmpty) ...[
        const SizedBox(height: 22),
        Rise(
          index: 1,
          child: Panel(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Your shelves are empty', style: display(20, color: Dn.text)),
                const SizedBox(height: 4),
                Text('Search for a book, read what people think of it, and keep it here.', style: sans(13, color: Dn.text2, height: 1.45)),
                const SizedBox(height: 14),
                PillButton(label: 'Find a book', icon: BkIcons.search, onTap: () => stores.goTab(1)),
              ],
            ),
          ),
        ),
      ],
      _Carousel(title: 'Want to read', books: shelf.on('want'), index: 4, empty: 'Nothing here yet. Add books from Search.', tag: 'want'),
      _Carousel(title: 'Finished', books: shelf.on('read'), index: 5, finished: true, tag: 'read'),
      _Carousel(title: 'Library', note: 'From Play Books', books: shelf.on('library'), index: 6, tag: 'lib'),
    ];
  }
}

class _TopBar extends StatelessWidget {
  const _TopBar({required this.stores});
  final Stores stores;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 56,
    child: Row(
      children: [
        Container(
          width: 34,
          height: 34,
          decoration: BoxDecoration(
            color: Dn.mark,
            borderRadius: BorderRadius.circular(10),
            boxShadow: const [BoxShadow(color: Color(0xCCB9602C), blurRadius: 22, spreadRadius: -8, offset: Offset(0, 8))],
          ),
          alignment: Alignment.center,
          child: const BkIcon(BkIcons.logo, size: 22, color: Color(0xFFFFF6EA)),
        ),
        const SizedBox(width: 10),
        Semantics(
          header: true,
          child: Text('Bookly', style: display(21, color: Dn.text)),
        ),
        const Spacer(),
        RoundButton(BkIcons.search, label: 'Search', onTap: () => stores.goTab(1)),
        Press(
          onTap: () => stores.goTab(3),
          label: 'Your account',
          excludeChildSemantics: true,
          radius: 24,
          child: SizedBox(
            width: 48,
            height: 48,
            child: Center(
              child: Container(
                width: 34,
                height: 34,
                decoration: const BoxDecoration(color: Dn.ink3, shape: BoxShape.circle),
                alignment: Alignment.center,
                child: const BkIcon(BkIcons.me, size: 19, color: Dn.gold),
              ),
            ),
          ),
        ),
      ],
    ),
  );
}

class _Greeting extends StatelessWidget {
  const _Greeting();

  static const _days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  static const _months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final hour = now.hour;
    final greeting = hour < 5
        ? 'Good night'
        : hour < 12
        ? 'Good morning'
        : hour < 17
        ? 'Good afternoon'
        : hour < 22
        ? 'Good evening'
        : 'Good night';
    final mood = hour < 5 || hour >= 20
        ? 'The desert is quiet. Your next chapter is waiting.'
        : hour < 12
        ? 'A fresh page, and the day ahead of it.'
        : 'Lamplight, a chapter or two, and a good book.';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Eyebrow('${_days[now.weekday - 1]} ${now.day} ${_months[now.month - 1]}'),
        const SizedBox(height: 6),
        Semantics(
          header: true,
          child: Text(greeting, style: display(34, color: Dn.text, height: 1.08)),
        ),
        const SizedBox(height: 6),
        Text(mood, style: sans(15, color: Dn.text2, height: 1.4)),
      ],
    );
  }
}

/// The book being listened to: its cover glowing in its own colour, the chapter, the narrator,
/// how far along, and a big violet play button.
class _ContinueListening extends StatefulWidget {
  const _ContinueListening({required this.entry, required this.detail});
  final ShelfBook? entry;
  final BookDetail? detail;

  @override
  State<_ContinueListening> createState() => _ContinueListeningState();
}

class _ContinueListeningState extends State<_ContinueListening> {
  /// The book is being loaded into the player: the button shows a spinner.
  bool _opening = false;

  Future<void> _play(BuildContext context, Book book) async {
    if (_opening) return;
    final detail = widget.detail;
    final scope = AppScope.of(context);
    final player = scope.player;
    if (player.book?.id == book.id) {
      if (!player.isPlaying) unawaited(player.toggle());
      openPlayer(context);
      return;
    }
    final api = scope.session.api;
    if (api == null) return;
    setState(() => _opening = true);
    try {
      final d = detail?.book.id == book.id ? detail! : await api.book(book.id);
      await player.open(d, api);
      unawaited(player.toggle());
      if (context.mounted) openPlayer(context);
    } catch (error) {
      if (context.mounted) reportError(context, error);
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final entry = widget.entry;
    final detail = widget.detail;
    final player = AppScope.of(context).player;
    final loaded = player.book != null && (entry == null || player.book!.id == entry.book.id);
    final book = entry?.book ?? player.book!;
    final playing = loaded && player.isPlaying;
    final d = detail?.book.id == book.id ? detail : null;
    final track = loaded ? player.currentTrack : d?.tracks.where((t) => t.index == d.start?.track).firstOrNull ?? d?.tracks.firstOrNull;
    final voice = loaded ? player.voiceName : d?.audio.voiceName;
    final progress = entry?.shelf.progress ?? 0;
    final tag = 'home-hero-${book.id}';
    final resume = d?.start != null || loaded;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Dn.ink1,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: Dn.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Positioned(
            left: -80,
            top: -70,
            width: 300,
            height: 320,
            child: CoverColor(
              url: book.coverUrl,
              seed: book.id,
              builder: (context, color) => Glow(color: color, breathe: true),
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Press(
                    onTap: () => openBook(context, book, heroTag: tag),
                    label: 'Open ${book.title}',
                    excludeChildSemantics: true,
                    radius: 10,
                    child: BookCover.of(book, width: 108, heroTag: tag),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: SizedBox(
                      height: 162,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const Flexible(child: Eyebrow('Continue listening', color: Dn.violet)),
                              if (playing) ...[const SizedBox(width: 8), const EqBars()],
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(
                            book.title,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: display(24, color: Dn.text, height: 1.1),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            book.authorLine,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: sans(13, color: Dn.text2),
                          ),
                          const SizedBox(height: 6),
                          RatingLine(book.best),
                          if (track != null)
                            Padding(
                              padding: const EdgeInsets.only(top: 2),
                              child: Text(
                                [track.title, if (voice != null) 'Read by $voice'].join(' · '),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: sans(12, color: Dn.text3),
                              ),
                            ),
                          const Spacer(),
                          if (entry != null)
                            Row(
                              children: [
                                Expanded(child: GrowBar(progress, height: 5, delay: 120)),
                                const SizedBox(width: 8),
                                Text(
                                  '${(progress * 100).round()}%',
                                  style: sans(12, weight: FontWeight.w700, color: Dn.gold, tabular: true),
                                ),
                              ],
                            ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Press(
                    onTap: () => _play(context, book),
                    label: playing ? 'Open the player' : 'Play ${book.title} and open the player',
                    excludeChildSemantics: true,
                    radius: 26,
                    child: PlayRings(
                      playing: playing,
                      size: 52,
                      dashed: false,
                      child: Container(
                        width: 52,
                        height: 52,
                        decoration: const BoxDecoration(
                          color: Dn.violet,
                          shape: BoxShape.circle,
                          boxShadow: [BoxShadow(color: Color(0xB3A99BFF), blurRadius: 28, spreadRadius: -8, offset: Offset(0, 10))],
                        ),
                        alignment: Alignment.center,
                        child: _opening ? const Spinner(size: 22, color: Dn.ink0) : BkIcon(playing ? BkIcons.pause : BkIcons.play, color: Dn.ink0),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          playing ? 'Playing now' : (resume && track != null ? 'Resume ${track.title}' : 'Start listening'),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: sans(14, weight: FontWeight.w700, color: Dn.text),
                        ),
                        Text(
                          playing ? 'Tap for the player and the text' : 'The text reads along with the voice',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: sans(12, color: Dn.text3),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ReadingCard extends StatelessWidget {
  const _ReadingCard({required this.entry});
  final ShelfBook entry;

  @override
  Widget build(BuildContext context) {
    final book = entry.book;
    final tag = 'home-reading-${book.id}';
    final progress = entry.shelf.progress;
    return Press(
      onTap: () => openBook(context, book, heroTag: tag),
      label: 'Reading now: ${book.title} by ${book.authorLine}, ${(progress * 100).round()} percent',
      excludeChildSemantics: true,
      radius: 20,
      scale: 0.98,
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Dn.ink1,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: Dn.line),
        ),
        clipBehavior: Clip.antiAlias,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Positioned(
              left: -52,
              top: -40,
              width: 170,
              height: 170,
              child: CoverColor(
                url: book.coverUrl,
                seed: book.id,
                builder: (context, color) => Glow(color: color, opacity: 0.42),
              ),
            ),
            Row(
              children: [
                BookCover.of(book, width: 56, heroTag: tag),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Eyebrow('Reading now', color: Dn.gold),
                          if (entry.hasAudio) ...[const SizedBox(width: 6), const BkIcon(BkIcons.headphones, size: 13, color: Dn.violet)],
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        book.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: display(18, color: Dn.text, height: 1.15),
                      ),
                      Text(
                        book.authorLine,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: sans(13, color: Dn.text2),
                      ),
                      if (book.best != null) Padding(padding: const EdgeInsets.only(top: 4), child: RatingLine(book.best)),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Expanded(child: GrowBar(progress)),
                          const SizedBox(width: 8),
                          Text(
                            '${(progress * 100).round()}%',
                            style: sans(12, weight: FontWeight.w700, color: Dn.gold, tabular: true),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 4),
                const BkIcon(BkIcons.forward, size: 20, color: Dn.text3),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _MangaCard extends StatelessWidget {
  const _MangaCard({required this.record});
  final MangaRecord record;

  @override
  Widget build(BuildContext context) {
    final book = record.book;
    return Press(
      onTap: () => openMangaRecord(context, record),
      label: 'Read ${book.title}, page ${record.page} of ${record.pages}',
      excludeChildSemantics: true,
      radius: 20,
      scale: 0.98,
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Dn.ink1,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: Dn.line),
        ),
        clipBehavior: Clip.antiAlias,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Positioned(
              right: -40,
              top: -30,
              width: 180,
              height: 180,
              child: CoverColor(
                url: book.coverUrl,
                seed: book.id,
                builder: (context, color) => Glow(color: color, opacity: 0.45),
              ),
            ),
            Row(
              children: [
                BookCover.of(book, width: 56),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Eyebrow(record.rightToLeft ? 'Manga · right to left' : 'Comic · left to right'),
                      const SizedBox(height: 4),
                      Text(
                        book.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: display(18, color: Dn.text, height: 1.15),
                      ),
                      Text('Page ${record.page} of ${record.pages}', style: sans(13, color: Dn.text2)),
                      const SizedBox(height: 8),
                      GrowBar(record.page / record.pages, rtl: record.rightToLeft),
                    ],
                  ),
                ),
                const SizedBox(width: 10),
                Container(
                  height: 36,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  decoration: BoxDecoration(color: Dn.gold, borderRadius: BorderRadius.circular(999)),
                  alignment: Alignment.center,
                  child: Text(
                    'Read',
                    style: sans(13, weight: FontWeight.w700, color: Dn.goldInk),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// A shelf as a sideways row of covers, each with its highest rating and source.
class _Carousel extends StatelessWidget {
  const _Carousel({required this.title, required this.books, required this.index, required this.tag, this.note, this.empty, this.finished = false});
  final String title;
  final List<ShelfBook> books;
  final int index;
  final String tag;
  final String? note;
  final String? empty;
  final bool finished;

  @override
  Widget build(BuildContext context) {
    if (books.isEmpty && empty == null) return const SizedBox.shrink();
    final line = MediaQuery.textScalerOf(context).scale(13) * 1.3;
    final small = MediaQuery.textScalerOf(context).scale(12) * 1.35;
    final height = 168 + 10 + line * 2 + (finished ? 0 : small) + 5 + small * 2 + (finished ? small + 3 : 0) + 24;
    return Rise(
      index: index,
      child: Padding(
        padding: const EdgeInsets.only(top: 26),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SectionTitle(title, trailing: trailingNote(note ?? (books.isEmpty ? '' : plural(books.length, 'book')))),
            if (books.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 14),
                child: Text(empty!, style: sans(14, color: Dn.text3)),
              )
            else
              SizedBox(
                height: height,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  clipBehavior: Clip.none,
                  padding: const EdgeInsets.only(top: 12),
                  itemCount: books.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 14),
                  itemBuilder: (context, i) => Rise(
                    index: i,
                    child: _CoverTile(entry: books[i], finished: finished, tag: '$tag-${books[i].book.id}'),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _CoverTile extends StatelessWidget {
  const _CoverTile({required this.entry, required this.finished, required this.tag});
  final ShelfBook entry;
  final bool finished;
  final String tag;

  @override
  Widget build(BuildContext context) {
    final book = entry.book;
    final mine = entry.shelf.myRating;
    return SizedBox(
      width: 112,
      child: Press(
        onTap: () => openBook(context, book, heroTag: tag),
        label: [book.title, book.authorLine, if (finished && mine != null) 'you rated it $mine'].join(', '),
        excludeChildSemantics: true,
        radius: 10,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                Positioned(
                  left: -18,
                  top: 4,
                  width: 148,
                  height: 196,
                  child: CoverColor(
                    url: book.coverUrl,
                    seed: book.id,
                    builder: (context, color) => Glow(color: color, opacity: 0.5),
                  ),
                ),
                BookCover.of(book, width: 112, heroTag: tag),
                if (entry.hasAudio)
                  Positioned(
                    left: 6,
                    bottom: 6,
                    child: Container(
                      padding: const EdgeInsets.all(5),
                      decoration: const BoxDecoration(color: Color(0xD90B0C16), shape: BoxShape.circle),
                      child: const BkIcon(BkIcons.headphones, size: 13, color: Dn.violet),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              book.title,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: sans(13, weight: FontWeight.w700, color: Dn.text, height: 1.3),
            ),
            if (!finished)
              Text(
                book.authorLine,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: sans(12, color: Dn.text3, height: 1.35),
              ),
            RatingStack(book.best),
            if (finished && mine != null)
              Padding(
                padding: const EdgeInsets.only(top: 3),
                child: Text(
                  'You rated it $mine',
                  style: sans(11, weight: FontWeight.w700, color: Dn.text2),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _ForYouHeader extends StatelessWidget {
  const _ForYouHeader({required this.feed});
  final FeedStore feed;

  @override
  Widget build(BuildContext context) => Row(
    crossAxisAlignment: CrossAxisAlignment.end,
    children: [
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Semantics(
              header: true,
              child: Text('For you', style: display(26, color: Dn.text)),
            ),
            const SizedBox(height: 2),
            Text('Thumbs up for more like it, thumbs down for less. It never runs out.', style: sans(13, color: Dn.text3, height: 1.4)),
          ],
        ),
      ),
      const SizedBox(width: 12),
      trailingNote(feed.shown == 0 ? '' : '${feed.shown} picks'),
    ],
  );
}

class _Taste extends StatelessWidget {
  const _Taste({required this.liked});
  final List<String> liked;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 28,
    child: ListView(
      scrollDirection: Axis.horizontal,
      clipBehavior: Clip.none,
      children: [
        const Center(
          child: Padding(
            padding: EdgeInsets.only(right: 8),
            child: Eyebrow('Tuned to your taste', color: Dn.violet),
          ),
        ),
        if (liked.isEmpty)
          Center(
            child: Text('a thumbs up or two shapes it', style: sans(12, color: Dn.text3)),
          ),
        for (final g in liked)
          Container(
            margin: const EdgeInsets.only(right: 6),
            height: 26,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(color: Dn.violetSoft, borderRadius: BorderRadius.circular(999)),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 6,
                  height: 6,
                  decoration: const BoxDecoration(color: Dn.violet, shape: BoxShape.circle),
                ),
                const SizedBox(width: 5),
                Text(
                  g,
                  style: sans(12, weight: FontWeight.w700, color: Dn.violetInk),
                ),
              ],
            ),
          ),
      ],
    ),
  );
}

/// "For you" and the genres, stuck under the top of the screen while the feed scrolls.
class _GenreChips extends SliverPersistentHeaderDelegate {
  _GenreChips({required this.feed, required this.onPick});
  final FeedStore feed;
  final ValueChanged<String> onPick;

  static const _height = 64.0;

  @override
  double get minExtent => _height;

  @override
  double get maxExtent => _height;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlapsContent) {
    final chips = ['for-you', ...feed.genres];
    return ClipRect(
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
        child: Container(
          color: const Color(0xE60B0C16),
          child: Semantics(
            container: true,
            label: 'Pick a genre',
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              itemCount: chips.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, i) {
                final value = chips[i];
                final on = value == feed.genre;
                return Semantics(
                  selected: on,
                  child: Press(
                    onTap: () => onPick(value),
                    label: value == 'for-you' ? 'For you' : value,
                    excludeChildSemantics: true,
                    radius: 999,
                    // 48 tall to the finger, 44 to the eye.
                    child: SizedBox(
                      height: 48,
                      child: Center(
                        child: AnimatedContainer(
                          duration: motion(context, 250),
                          height: 44,
                          padding: const EdgeInsets.symmetric(horizontal: 16),
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: on ? Dn.gold : Dn.ink2,
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(color: on ? Dn.gold : Dn.line),
                          ),
                          child: Text(
                            value == 'for-you' ? 'For you' : value,
                            style: sans(13, weight: FontWeight.w700, color: on ? Dn.goldInk : Dn.text2),
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ),
      ),
    );
  }

  @override
  bool shouldRebuild(_GenreChips old) => true;
}

/// The end of what has loaded so far: more comes by itself, or with this button.
class _Sentinel extends StatefulWidget {
  const _Sentinel({required this.feed});
  final FeedStore feed;

  @override
  State<_Sentinel> createState() => _SentinelState();
}

class _SentinelState extends State<_Sentinel> with SingleTickerProviderStateMixin {
  late final AnimationController _spin = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));

  @override
  void didUpdateWidget(_Sentinel old) {
    super.didUpdateWidget(old);
    _sync();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  void _sync() {
    if (widget.feed.loading && !calm(context)) {
      if (!_spin.isAnimating) _spin.repeat();
    } else {
      _spin.stop();
    }
  }

  @override
  void dispose() {
    _spin.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final feed = widget.feed;
    return Column(
      children: [
        Center(
          child: Press(
            onTap: feed.loading ? null : () => feed.loadMore(manual: true),
            label: feed.loading ? 'Loading more books' : 'Load more books',
            excludeChildSemantics: true,
            radius: 999,
            child: Container(
              height: 48,
              padding: const EdgeInsets.symmetric(horizontal: 22),
              decoration: BoxDecoration(
                color: Dn.ink2,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: Dn.line2),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  RotationTransition(
                    turns: _spin,
                    child: const BkIcon(BkIcons.refresh, size: 18, color: Dn.gold),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    feed.loading ? 'Finding more…' : 'Load more',
                    style: sans(14, weight: FontWeight.w700, color: Dn.text),
                  ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: 8),
        Text(
          feed.stalled
              ? 'No new picks just now. Try again in a moment.'
              : feed.legacy
              ? 'From your suggestions. The endless feed comes with the next server update.'
              : 'More keep coming as you scroll, tuned by every thumb.',
          textAlign: TextAlign.center,
          style: sans(12, color: Dn.text3),
        ),
      ],
    );
  }
}
