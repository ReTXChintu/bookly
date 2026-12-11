import 'package:flutter/material.dart';

import '../config.dart';
import '../updates.dart';
import '../api.dart';
import '../main.dart';
import '../session.dart';
import '../widgets.dart';
import 'book_screen.dart';
import 'player_screen.dart';

/// The reader's shelves, loaded once and shared by the tabs.
class ShelfStore extends ChangeNotifier {
  ShelfStore(this.session);
  final Session session;

  List<ShelfBook>? books;
  Object? error;
  bool _disposed = false;

  /// The home feed: books suggested from what is on the shelves. Null until loaded, or offline.
  Feed? feed;

  /// The genre the feed is narrowed to, or null for "For you".
  String? genre;
  bool feedLoading = false;

  Future<void> load() async {
    final api = session.api;
    if (api == null) return;
    try {
      final loaded = await api.shelf();
      books = loaded;
      error = null;
    } catch (e) {
      error = e;
    }
    if (!_disposed) notifyListeners();
    if (error != null) return;
    // After the shelves, so they never wait for it: the server may be working the feed out.
    await loadFeed();
  }

  Future<void> loadFeed() async {
    final api = session.api;
    if (api == null) return;
    feedLoading = true;
    if (!_disposed) notifyListeners();
    try {
      feed = await api.feed(genre: genre);
    } catch (_) {
      // The shelves still show; the feed comes back with the next refresh.
    }
    feedLoading = false;
    if (!_disposed) notifyListeners();
  }

  Future<void> pickGenre(String? id) async {
    if (id == genre) return;
    genre = id;
    await loadFeed();
  }

  /// "More like this" / "Not interested" (or taking it back), shown at once and sent to the server.
  /// The rows themselves change the next time the feed is loaded, once the server has reworked it.
  Future<void> train(String bookId, String? kind) async {
    final current = feed;
    if (current != null) {
      if (kind == null) {
        current.feedback.remove(bookId);
      } else {
        current.feedback[bookId] = kind;
      }
      if (kind == 'hide') {
        for (final group in current.groups) {
          group.books.removeWhere((b) => b.id == bookId);
        }
        current.groups.removeWhere((g) => g.books.isEmpty);
        current.hidden += 1;
      }
      if (!_disposed) notifyListeners();
    }
    try {
      await session.api?.trainFeed(bookId, kind);
    } catch (_) {
      await loadFeed(); // put back what the server really has
    }
  }

  Future<void> showHidden() async {
    try {
      await session.api?.showHidden();
    } catch (_) {}
    await loadFeed();
  }

  /// Which shelf a book is on (want | reading | read | library), or null.
  String? statusOf(String bookId) {
    for (final b in books ?? const <ShelfBook>[]) {
      if (b.book.id == bookId) return b.shelf.status;
    }
    return null;
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;
  ShelfStore? _shelf;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _shelf ??= ShelfStore(AppScope.of(context).session)..load();
  }

  @override
  void dispose() {
    _shelf?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final shelf = _shelf!;
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: IndexedStack(
          index: _tab,
          children: [
            ShelvesTab(shelf: shelf),
            SearchTab(shelf: shelf),
            const DownloadsTab(),
          ],
        ),
      ),
      bottomNavigationBar: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const NowPlayingBar(),
          _Tabs(selected: _tab, onSelected: (i) => setState(() => _tab = i)),
        ],
      ),
    );
  }
}

/// Opens a book's screen. The shelves are read again when it closes, as the book may have moved.
Future<void> openBook(BuildContext context, String bookId, ShelfStore shelf) async {
  await Navigator.of(context).push(MaterialPageRoute(builder: (_) => BookScreen(bookId: bookId)));
  await shelf.load();
}

void openPlayer(BuildContext context) {
  Navigator.of(context).push(MaterialPageRoute(fullscreenDialog: true, builder: (_) => const PlayerScreen()));
}

class _Tabs extends StatelessWidget {
  const _Tabs({required this.selected, required this.onSelected});
  final int selected;
  final ValueChanged<int> onSelected;

  static const _items = [(BkIcons.shelves, 'Shelves'), (BkIcons.search, 'Search'), (BkIcons.download, 'Downloads')];

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return Material(
      color: c.surface,
      child: Container(
        decoration: BoxDecoration(
          border: Border(top: BorderSide(color: c.border)),
        ),
        padding: EdgeInsets.fromLTRB(8, 4, 8, 10 + MediaQuery.paddingOf(context).bottom),
        child: Row(
          children: [
            for (final (i, (icon, label)) in _items.indexed)
              Expanded(
                child: Semantics(
                  selected: i == selected,
                  button: true,
                  child: InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: () => onSelected(i),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 56),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          BkIcon(icon, size: 22, color: i == selected ? c.accent : c.muted),
                          const SizedBox(height: 4),
                          Text(
                            label,
                            style: sans(12, weight: FontWeight.w600, color: i == selected ? c.accent : c.muted),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// The book that is loaded in the player, with a play/pause button. Tapping it opens the player.
class NowPlayingBar extends StatelessWidget {
  const NowPlayingBar({super.key});

  @override
  Widget build(BuildContext context) {
    final player = AppScope.of(context).player;
    final c = Bk.of(context);
    return ListenableBuilder(
      listenable: player,
      builder: (context, _) {
        final book = player.book;
        if (book == null) return const SizedBox.shrink();
        final track = player.currentTrack;
        final playing = player.audio.playing;
        final state = playing ? (player.voiceName == null ? 'Playing' : '${player.voiceName} is reading') : 'Paused';
        return Material(
          color: c.surface2,
          child: Stack(
            children: [
              Container(
                decoration: BoxDecoration(
                  border: Border(top: BorderSide(color: c.border)),
                ),
                padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
                child: Row(
                  children: [
                    Expanded(
                      child: Semantics(
                        button: true,
                        label: 'Open the player: ${book.title}${track == null ? '' : ', ${track.title}'}',
                        excludeSemantics: true,
                        child: InkWell(
                          onTap: () => openPlayer(context),
                          child: Row(
                            children: [
                              Cover(book, width: 32, radius: 3),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      book.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: sans(14, weight: FontWeight.w600, color: c.text),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      track == null ? state : '${track.title} · $state',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: sans(12, color: c.muted),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    RoundIconButton(
                      playing ? BkIcons.pause : BkIcons.play,
                      size: 48,
                      tooltip: playing ? 'Pause' : 'Play',
                      onPressed: () => playing ? player.audio.pause() : player.audio.play(),
                    ),
                  ],
                ),
              ),
              // How far through the chapter the voice is.
              Positioned(
                left: 0,
                right: 0,
                top: 0,
                height: 2,
                child: StreamBuilder<Duration>(
                  stream: player.audio.positionStream,
                  builder: (context, snapshot) {
                    final total = player.audio.duration ?? Duration(milliseconds: ((track?.seconds ?? 0) * 1000).round());
                    final position = snapshot.data ?? player.audio.position;
                    final value = total.inMilliseconds == 0 ? 0.0 : (position.inMilliseconds / total.inMilliseconds).clamp(0.0, 1.0);
                    return Align(
                      alignment: Alignment.centerLeft,
                      child: FractionallySizedBox(
                        widthFactor: value,
                        heightFactor: 1,
                        child: ColoredBox(color: c.accent),
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

// --- shelves ---------------------------------------------------------------------------

class ShelvesTab extends StatefulWidget {
  const ShelvesTab({super.key, required this.shelf});
  final ShelfStore shelf;

  @override
  State<ShelvesTab> createState() => _ShelvesTabState();
}

class _ShelvesTabState extends State<ShelvesTab> {
  static const _order = ['reading', 'want', 'read', 'library'];
  final _sectionKeys = {for (final status in _order) status: GlobalKey()};
  String? _picked;

  void _jumpTo(String status) {
    setState(() => _picked = status);
    final target = _sectionKeys[status]!.currentContext;
    if (target != null) {
      Scrollable.ensureVisible(
        target,
        duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 300),
        curve: Curves.easeOutCubic,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    return ListenableBuilder(
      listenable: widget.shelf,
      builder: (context, _) {
        final books = widget.shelf.books;
        final error = widget.shelf.error;
        if (error is ApiException && error.signedOut) {
          WidgetsBinding.instance.addPostFrameCallback((_) => scope.session.signOut());
        }
        final on = books == null
            ? null
            : (_picked != null && books.any((b) => b.shelf.status == _picked)
                  ? _picked
                  : _order.where((s) => books.any((b) => b.shelf.status == s)).firstOrNull);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ScreenHeader(
              'Shelves',
              trailing: PopupMenuButton<String>(
                tooltip: 'More',
                position: PopupMenuPosition.under,
                icon: BkIcon(BkIcons.more, color: Bk.of(context).text),
                onSelected: (_) => scope.session.signOut(),
                itemBuilder: (context) => [
                  PopupMenuItem(
                    enabled: false,
                    height: 36,
                    child: Text(appVersion == 'dev' ? 'Bookly development build' : 'Bookly v$appVersion', style: sans(13, color: Bk.of(context).muted)),
                  ),
                  PopupMenuItem(
                    value: 'out',
                    child: Row(
                      children: [
                        BkIcon(BkIcons.signOut, size: 20, color: Bk.of(context).text),
                        const SizedBox(width: 12),
                        Flexible(child: Text('Sign out of ${scope.session.server.replaceFirst(RegExp(r'^https?://'), '')}', overflow: TextOverflow.ellipsis)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const UpdateBanner(),
            if (books != null && books.isNotEmpty)
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.fromLTRB(16, 6, 16, 14),
                child: Row(
                  children: [
                    for (final status in _order) ...[
                      if (status != _order.first) const SizedBox(width: 8),
                      _ShelfChip(
                        label: shelfNames[status]!,
                        count: books.where((b) => b.shelf.status == status).length,
                        on: status == on,
                        onTap: () => _jumpTo(status),
                      ),
                    ],
                  ],
                ),
              ),
            Expanded(
              child: books == null
                  ? (error == null
                        ? const Center(child: CircularProgressIndicator())
                        : Problem(message: '$error\n\nBooks you downloaded are under Downloads.', onRetry: widget.shelf.load))
                  : RefreshIndicator(
                      onRefresh: widget.shelf.load,
                      child: books.isEmpty
                          ? ListView(
                              padding: const EdgeInsets.only(bottom: 24),
                              children: [
                                const SizedBox(height: 60),
                                const EmptyNote('Your shelves are empty. Search for a book to add it.'),
                                const SizedBox(height: 40),
                                ..._feed(),
                              ],
                            )
                          : SingleChildScrollView(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.only(top: 4, bottom: 24),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  for (final status in _order) ...[
                                    if (books.any((b) => b.shelf.status == status))
                                      Padding(
                                        key: _sectionKeys[status],
                                        padding: const EdgeInsets.only(bottom: 26),
                                        child: _section(status, books.where((b) => b.shelf.status == status).toList()),
                                      ),
                                    // The feed sits under what is being read, above the other shelves.
                                    if (status == 'reading') ..._feed(),
                                  ],
                                ],
                              ),
                            ),
                    ),
            ),
          ],
        );
      },
    );
  }

  /// "Suggested for you": genre chips, then one sideways row of covers per reason, each with
  /// "More like this" and "Not interested" under it.
  List<Widget> _feed() {
    final store = widget.shelf;
    final feed = store.feed;
    if (feed == null) return const [];
    final c = Bk.of(context);
    final line = MediaQuery.textScalerOf(context).scale(13) * 1.3;
    Widget chip(String label, String? id) {
      final on = store.genre == id;
      return Padding(
        padding: const EdgeInsets.only(right: 8),
        child: ChoiceChip(
          label: Text(label),
          selected: on,
          showCheckmark: false,
          onSelected: (_) => store.pickGenre(id),
          labelStyle: sans(14, weight: FontWeight.w600, color: on ? c.onAccent : c.text),
          selectedColor: c.accent,
          backgroundColor: Colors.transparent,
          side: BorderSide(color: on ? c.accent : c.border),
          shape: const StadiumBorder(),
          materialTapTargetSize: MaterialTapTargetSize.padded,
        ),
      );
    }

    return [
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
        child: Semantics(
          header: true,
          child: Text('Suggested for you', style: serif(22, weight: FontWeight.w500, color: c.text, height: 1.25)),
        ),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
        child: Text('Picked from what is on your shelves. + for more like a book, × if it is not for you.', style: sans(13, color: c.muted, height: 1.4)),
      ),
      SizedBox(
        height: 52,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          children: [chip('For you', null), for (final g in feed.genres) chip(g.label, g.id)],
        ),
      ),
      const SizedBox(height: 12),
      if (store.feedLoading && feed.groups.isEmpty)
        const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
      else if (feed.groups.isEmpty)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 26),
          child: Text('Nothing to suggest here yet. Try another genre, or put a few books on your shelves.', style: sans(14, color: c.muted)),
        ),
      for (final group in feed.groups)
        Padding(
          padding: const EdgeInsets.only(bottom: 26),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Caps(group.title),
              ),
              if (group.reason != null && group.reason!.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
                  child: Text(group.reason!, style: sans(13, color: c.muted, height: 1.4)),
                ),
              const SizedBox(height: 12),
              SizedBox(
                height: 144 + 6 + line + 2 + line + 6 + line + 2 + 44,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  itemCount: group.books.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 12),
                  itemBuilder: (context, i) {
                    final book = group.books[i];
                    return _FeedCover(
                      book,
                      more: feed.feedback[book.id] == 'more',
                      onTap: () => openBook(context, book.id, store),
                      onMore: () => store.train(book.id, feed.feedback[book.id] == 'more' ? null : 'more'),
                      onHide: () {
                        store.train(book.id, 'hide');
                        ScaffoldMessenger.of(context)
                          ..hideCurrentSnackBar()
                          ..showSnackBar(SnackBar(
                            // A snack bar with an action stays until dismissed unless told otherwise.
                            persist: false,
                            duration: const Duration(seconds: 5),
                            content: Text('${book.title} hidden from your suggestions'),
                            action: SnackBarAction(label: 'Undo', onPressed: () => store.train(book.id, null).then((_) => store.loadFeed())),
                          ));
                      },
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      if (feed.hidden > 0)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 26),
          child: Row(children: [
            Expanded(child: Text('${feed.hidden == 1 ? '1 book is' : '${feed.hidden} books are'} hidden from your suggestions.', style: sans(13, color: c.muted))),
            TextButton(
              style: TextButton.styleFrom(foregroundColor: c.accent, minimumSize: const Size(44, 44), textStyle: sans(14, weight: FontWeight.w600)),
              onPressed: store.showHidden,
              child: const Text('Show them again'),
            ),
          ]),
        ),
    ];
  }

  Widget _section(String status, List<ShelfBook> books) {
    final c = Bk.of(context);
    final title = shelfNames[status]!;
    if (status == 'reading') {
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Caps(title),
            for (final b in books)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: _ReadingCard(b, onTap: () => openBook(context, b.book.id, widget.shelf)),
              ),
          ],
        ),
      );
    }
    final lines = MediaQuery.textScalerOf(context).scale(13) * 1.3;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            children: [
              Expanded(child: Caps(title)),
              if (books.length > 3)
                TextButton(
                  style: TextButton.styleFrom(
                    minimumSize: const Size(44, 44),
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    foregroundColor: c.accent,
                    textStyle: sans(14, weight: FontWeight.w600),
                  ),
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => ShelfListScreen(status: status, shelf: widget.shelf),
                    ),
                  ),
                  child: Text('See all ${books.length}'),
                ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        SizedBox(
          height: 144 + 6 + lines + 6 + lines + 2,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            itemCount: books.length,
            separatorBuilder: (_, _) => const SizedBox(width: 12),
            itemBuilder: (context, i) => _ShelfCover(books[i], onTap: () => openBook(context, books[i].book.id, widget.shelf)),
          ),
        ),
      ],
    );
  }
}

class _ShelfChip extends StatelessWidget {
  const _ShelfChip({required this.label, required this.count, required this.on, required this.onTap});
  final String label;
  final int count;
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return Opacity(
      opacity: count == 0 ? 0.55 : 1,
      child: Semantics(
        button: true,
        selected: on,
        label: '$label, ${plural(count, 'book')}',
        excludeSemantics: true,
        child: Material(
          color: on ? c.accent : c.surface2,
          shape: const StadiumBorder(),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: count == 0 ? null : onTap,
            child: Container(
              height: 44,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    label,
                    style: sans(14, weight: FontWeight.w600, color: on ? c.onAccent : c.text),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    '$count',
                    style: sans(14, weight: FontWeight.w500, color: on ? c.onAccent : c.muted, tabular: true),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A book being read: a card with its cover, where the reader is, and a bar for how far.
class _ReadingCard extends StatelessWidget {
  const _ReadingCard(this.entry, {required this.onTap});
  final ShelfBook entry;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    final book = entry.book;
    final rating = book.bestRating;
    final percent = (entry.shelf.progress * 100).round();
    return Material(
      color: c.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(color: c.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Align(alignment: Alignment.topCenter, child: Cover(book, width: 60, radius: 3)),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        book.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: serif(18, color: c.text, height: 1.25),
                      ),
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          Flexible(
                            child: Text(
                              book.authorLine,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: sans(14, color: c.muted),
                            ),
                          ),
                          if (entry.shelf.owned) ...[const SizedBox(width: 8), const PlayBooksChip()],
                        ],
                      ),
                      const Spacer(),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          if (rating != null) ...[StarRating(rating), const SizedBox(width: 8)],
                          if (entry.hasAudio) const AudioChip(),
                          const Spacer(),
                          if (percent > 0) Text('$percent% read', style: sans(13, color: c.muted, tabular: true)),
                        ],
                      ),
                      const SizedBox(height: 6),
                      ThinBar(entry.shelf.progress, height: 4, track: c.border),
                    ],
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

/// A book on one of the other shelves: its cover, with the author and rating under it.
class _ShelfCover extends StatelessWidget {
  const _ShelfCover(this.entry, {required this.onTap});
  final ShelfBook entry;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    final book = entry.book;
    final rating = book.bestRating;
    return Semantics(
      button: true,
      label: '${book.title}, ${book.authorLine}',
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(4),
        child: SizedBox(
          width: 96,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Stack(
                children: [
                  Cover(book, width: 96),
                  if (entry.hasAudio) const Positioned(left: 6, bottom: 6, child: AudioChip()),
                  if (entry.shelf.owned)
                    Positioned(
                      right: 6,
                      bottom: 6,
                      child: Container(
                        width: 20,
                        height: 20,
                        decoration: const BoxDecoration(color: Color(0xC714120F), shape: BoxShape.circle),
                        alignment: Alignment.center,
                        child: const BkIcon(BkIcons.playBooks, size: 12, color: Color(0xFFECE7DE), label: 'From Play Books'),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                book.authorLine,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: sans(13, color: c.muted, height: 1.3),
              ),
              const SizedBox(height: 6),
              if (rating != null) StarRating(rating),
            ],
          ),
        ),
      ),
    );
  }
}

/// A suggested book in the feed: cover, title, author and rating, with "More like this" and
/// "Not interested" under it.
class _FeedCover extends StatelessWidget {
  const _FeedCover(this.book, {required this.onTap, required this.onMore, required this.onHide, this.more = false});
  final Book book;
  final VoidCallback onTap;
  final VoidCallback onMore;
  final VoidCallback onHide;

  /// "More like this" is on for this book.
  final bool more;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    final rating = book.bestRating;
    Widget small(String tooltip, IconData icon, VoidCallback onPressed, {bool on = false}) => Expanded(
      child: SizedBox(
        height: 36,
        child: OutlinedButton(
          onPressed: onPressed,
          style: OutlinedButton.styleFrom(
            padding: EdgeInsets.zero,
            minimumSize: const Size(44, 36),
            backgroundColor: on ? c.accent : null,
            foregroundColor: on ? c.onAccent : c.muted,
            side: BorderSide(color: on ? c.accent : c.border),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          ),
          child: Tooltip(message: tooltip, child: Icon(icon, size: 18, semanticLabel: tooltip)),
        ),
      ),
    );
    return SizedBox(
      width: 96,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Semantics(
            button: true,
            label: '${book.title}, ${book.authorLine}',
            child: InkWell(
              onTap: onTap,
              borderRadius: BorderRadius.circular(4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Cover(book, width: 96),
                  const SizedBox(height: 6),
                  Text(book.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: sans(13, weight: FontWeight.w600, color: c.text, height: 1.3)),
                  const SizedBox(height: 2),
                  Text(book.authorLine, maxLines: 1, overflow: TextOverflow.ellipsis, style: sans(13, color: c.muted, height: 1.3)),
                  const SizedBox(height: 6),
                  if (rating != null) StarRating(rating),
                ],
              ),
            ),
          ),
          const Spacer(),
          Row(children: [
            small(more ? 'More like this: on' : 'More like this', Icons.add, onMore, on: more),
            const SizedBox(width: 6),
            small('Not interested', Icons.close, onHide),
          ]),
        ],
      ),
    );
  }
}

/// A book as one row of a list: search results, and a whole shelf.
class BookRow extends StatelessWidget {
  const BookRow({super.key, required this.book, required this.onTap, this.shelfStatus, this.hasAudio = false, this.first = false});
  final Book book;
  final VoidCallback onTap;

  /// The shelf the book is on, shown as a tick mark at the right.
  final String? shelfStatus;
  final bool hasAudio;
  final bool first;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    final rating = book.bestRating;
    final source = book.ratings.entries.where((e) => identical(e.value, rating)).map((e) => ratingSourceNames[e.key] ?? e.key).firstOrNull;
    return InkWell(
      onTap: onTap,
      child: Container(
        decoration: BoxDecoration(
          border: first ? null : Border(top: BorderSide(color: c.divider)),
        ),
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Align(alignment: Alignment.topCenter, child: Cover(book, width: 56, radius: 3)),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      book.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: serif(17, color: c.text, height: 1.25),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      [book.authorLine, ?book.year].join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: sans(14, color: c.muted),
                    ),
                    const Spacer(),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        if (rating != null) ...[StarRating(rating, color: c.accent, bold: true), const SizedBox(width: 6)],
                        Expanded(
                          child: Text(
                            rating == null ? 'No ratings yet' : (source ?? ''),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: sans(13, color: c.muted),
                          ),
                        ),
                        if (hasAudio) ...[const SizedBox(width: 8), const AudioChip()],
                        if (shelfStatus != null) ...[const SizedBox(width: 8), TickChip(shelfNames[shelfStatus] ?? shelfStatus!)],
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Every book on one shelf, opened from "See all".
class ShelfListScreen extends StatelessWidget {
  const ShelfListScreen({super.key, required this.status, required this.shelf});
  final String status;
  final ShelfStore shelf;

  @override
  Widget build(BuildContext context) {
    return PageBars(
      child: Scaffold(
        body: SafeArea(
          child: ListenableBuilder(
            listenable: shelf,
            builder: (context, _) {
              final books = (shelf.books ?? const <ShelfBook>[]).where((b) => b.shelf.status == status).toList();
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: RoundIconButton(BkIcons.back, tooltip: 'Back to shelves', onPressed: () => Navigator.of(context).maybePop()),
                    ),
                  ),
                  ScreenHeader(shelfNames[status] ?? status),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                    child: Text(plural(books.length, 'book'), style: sans(13, color: Bk.of(context).muted)),
                  ),
                  Expanded(
                    child: ListView.builder(
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                      itemCount: books.length,
                      itemBuilder: (context, i) =>
                          BookRow(book: books[i].book, hasAudio: books[i].hasAudio, onTap: () => openBook(context, books[i].book.id, shelf)),
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

// --- search ----------------------------------------------------------------------------

class SearchTab extends StatefulWidget {
  const SearchTab({super.key, required this.shelf});
  final ShelfStore shelf;

  @override
  State<SearchTab> createState() => _SearchTabState();
}

class _SearchTabState extends State<SearchTab> {
  final _query = TextEditingController();
  final _focus = FocusNode();
  Future<SearchResult>? _result;

  @override
  void initState() {
    super.initState();
    _focus.addListener(() => setState(() {}));
    _query.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _query.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _search() {
    final query = _query.text.trim();
    if (query.isEmpty) return;
    FocusScope.of(context).unfocus();
    setState(() => _result = AppScope.of(context).session.api!.search(query));
  }

  void _clear() {
    _query.clear();
    setState(() => _result = null);
    _focus.requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const ScreenHeader('Search'),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
          child: Container(
            height: 52,
            padding: const EdgeInsets.only(left: 14, right: 4),
            decoration: BoxDecoration(
              color: c.surface,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: _focus.hasFocus || _query.text.isNotEmpty ? c.accent : c.fieldBorder),
            ),
            child: Row(
              children: [
                BkIcon(BkIcons.search, size: 20, color: c.muted),
                const SizedBox(width: 10),
                Expanded(
                  child: Semantics(
                    label: 'Search books',
                    child: TextField(
                      controller: _query,
                      focusNode: _focus,
                      textInputAction: TextInputAction.search,
                      autocorrect: false,
                      onSubmitted: (_) => _search(),
                      style: sans(16, color: c.text),
                      decoration: InputDecoration(
                        hintText: 'Title, author or ISBN',
                        hintStyle: sans(16, color: c.muted),
                        filled: false,
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                        contentPadding: EdgeInsets.zero,
                      ),
                    ),
                  ),
                ),
                if (_query.text.isNotEmpty)
                  RoundIconButton(BkIcons.x, iconSize: 18, color: c.muted, tooltip: 'Clear search', onPressed: _clear)
                else
                  const SizedBox(width: 10),
              ],
            ),
          ),
        ),
        Expanded(
          child: _result == null
              ? const EmptyNote('Search Google Books and Open Library together.')
              : FutureBuilder<SearchResult>(
                  future: _result,
                  builder: (context, snapshot) {
                    if (snapshot.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator());
                    if (snapshot.hasError) return Problem(message: '${snapshot.error}', onRetry: _search);
                    final result = snapshot.data!;
                    return ListenableBuilder(
                      listenable: widget.shelf,
                      builder: (context, _) => Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Padding(
                            padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  result.books.isEmpty ? 'No books found' : '${plural(result.books.length, 'book')} from Google Books and Open Library',
                                  style: sans(13, color: c.muted),
                                ),
                                for (final notice in result.notices)
                                  Padding(
                                    padding: const EdgeInsets.only(top: 4),
                                    child: Text(notice, style: sans(13, color: c.muted, height: 1.4)),
                                  ),
                              ],
                            ),
                          ),
                          Expanded(
                            child: result.books.isEmpty
                                ? const EmptyNote('No books found. Try fewer words.')
                                : ListView.builder(
                                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                                    itemCount: result.books.length,
                                    itemBuilder: (context, i) {
                                      final book = result.books[i];
                                      return BookRow(
                                        book: book,
                                        shelfStatus: widget.shelf.statusOf(book.id),
                                        onTap: () => openBook(context, book.id, widget.shelf),
                                      );
                                    },
                                  ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

// --- downloads -------------------------------------------------------------------------

/// Books with audio saved on the phone. Works with the server unreachable.
class DownloadsTab extends StatelessWidget {
  const DownloadsTab({super.key});

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final c = Bk.of(context);
    return ListenableBuilder(
      listenable: Listenable.merge([scope.downloads, scope.player]),
      builder: (context, _) {
        final downloads = scope.downloads;
        final books = downloads.downloaded();
        final saved = books.where((d) => downloads.count(d.book.id, d.tracks) > 0).length;
        final bytes = books.fold<int>(0, (sum, d) => sum + downloads.bytes(d.book.id));
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const ScreenHeader('Downloads'),
            if (books.isEmpty)
              const Expanded(
                child: EmptyNote('Nothing downloaded yet. Open a book with audio and choose “Download for offline” to listen without a connection.'),
              )
            else ...[
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                  decoration: BoxDecoration(
                    color: c.surface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: c.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.baseline,
                        textBaseline: TextBaseline.alphabetic,
                        children: [
                          Expanded(
                            child: Text(
                              '${plural(saved, 'book')} saved on this phone',
                              style: sans(14, weight: FontWeight.w600, color: c.text),
                            ),
                          ),
                          Text(fileSize(bytes), style: sans(14, color: c.muted, tabular: true)),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text('Saved books play without a connection.', style: sans(13, color: c.muted)),
                    ],
                  ),
                ),
              ),
              Expanded(
                child: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [for (final detail in books) _DownloadRow(detail)]),
              ),
            ],
          ],
        );
      },
    );
  }
}

class _DownloadRow extends StatelessWidget {
  const _DownloadRow(this.detail);
  final BookDetail detail;

  Future<void> _play(BuildContext context) async {
    final scope = AppScope.of(context);
    try {
      await scope.player.open(detail, scope.session.api, downloadedOnly: true);
      if (context.mounted) openPlayer(context);
    } catch (error) {
      if (context.mounted) reportError(context, error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final c = Bk.of(context);
    final book = detail.book;
    final downloads = scope.downloads;
    final progress = downloads.inProgress[book.id];
    final onPhone = detail.tracks.where((t) => downloads.has(book.id, t.index)).toList();
    final seconds = onPhone.fold<double>(0, (sum, t) => sum + t.seconds);
    final playingNow = scope.player.book?.id == book.id && scope.player.audio.playing;
    final whole = onPhone.length == detail.tracks.length;

    final Widget status;
    if (progress != null) {
      status = ThinBar(progress, height: 4);
    } else {
      final ink = playingNow ? c.accent : c.text;
      final words = '${whole ? 'Saved' : '${onPhone.length} of ${plural(detail.tracks.length, 'chapter')} saved'}${playingNow ? ' · playing now' : ''}';
      status = Row(
        children: [
          BkIcon(BkIcons.check, size: 14, color: ink),
          const SizedBox(width: 5),
          Flexible(
            child: Text(
              words,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: sans(13, weight: FontWeight.w600, color: ink),
            ),
          ),
        ],
      );
    }

    return Container(
      decoration: BoxDecoration(
        border: Border(top: BorderSide(color: c.divider)),
      ),
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(
        children: [
          Expanded(
            child: InkWell(
              onTap: onPhone.isEmpty ? null : () => _play(context),
              child: Row(
                children: [
                  Cover(book, width: 48, radius: 3),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          book.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: serif(17, color: c.text, height: 1.25),
                        ),
                        const SizedBox(height: 5),
                        Text(
                          progress != null
                              ? 'Downloading · ${(progress * 100).round()}%'
                              : [book.authorLine, spokenLength(seconds), fileSize(downloads.bytes(book.id))].join(' · '),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: sans(13, color: c.muted, tabular: true),
                        ),
                        const SizedBox(height: 5),
                        status,
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 6),
          if (progress != null)
            RoundIconButton(BkIcons.x, iconSize: 20, color: c.muted, tooltip: 'Cancel download of ${book.title}', onPressed: () => downloads.cancel(book.id))
          else
            RoundIconButton(
              BkIcons.trash,
              iconSize: 20,
              color: c.muted,
              tooltip: 'Remove the download of ${book.title}',
              onPressed: () => downloads.removeBook(book.id),
            ),
        ],
      ),
    );
  }
}
