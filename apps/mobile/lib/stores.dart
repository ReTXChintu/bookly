import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'debug_feed.dart';
import 'session.dart';
import 'widgets.dart' show showToast;

/// The reader's shelves, loaded once and shared by the tabs.
class ShelfStore extends ChangeNotifier {
  ShelfStore(this.session);
  final Session session;

  List<ShelfBook>? books;
  Object? error;
  bool loading = false;
  bool _disposed = false;

  /// The detail of the book in the "Continue listening" card, for its chapter and narrator.
  BookDetail? heroDetail;

  Future<void> load() async {
    final api = session.api;
    if (api == null) return;
    loading = true;
    _notify();
    try {
      books = await api.shelf();
      error = null;
    } catch (e) {
      error = e;
    }
    loading = false;
    _notify();
    unawaited(_loadHeroDetail());
  }

  Future<void> _loadHeroDetail() async {
    final hero = listening;
    final api = session.api;
    if (hero == null || api == null) return;
    // Fetched again on every load, for the chapter reached since.
    try {
      heroDetail = await api.book(hero.book.id);
      _notify();
    } catch (_) {
      // The card shows without the chapter.
    }
  }

  List<ShelfBook> on(String status) => [
    for (final b in books ?? const <ShelfBook>[])
      if (b.shelf.status == status) b,
  ];

  /// The book for "Continue listening": the most recently moved book being read that has audio.
  ShelfBook? get listening => on('reading').where((b) => b.hasAudio).firstOrNull;

  /// Which shelf a book is on (want | reading | read | library), or null.
  String? statusOf(String bookId) {
    for (final b in books ?? const <ShelfBook>[]) {
      if (b.book.id == bookId) return b.shelf.status;
    }
    return null;
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

// --- the endless feed ----------------------------------------------------------------------------

/// Where the feed's pages come from: the server's endless feed, the older suggestions (for a server
/// from before it), or made-up books in a debug build.
abstract class FeedSource {
  Future<FeedPage> page({required String genre, String? cursor, required int limit});
  Future<FeedGenres> genres();
  Future<void> vote(String bookId, String? vote);

  /// Books like [book] for its "Because you liked" strip; null to take them from the next page instead.
  Future<List<FeedItem>?> picksLike(Book book) async => null;
}

class ServerFeed extends FeedSource {
  ServerFeed(this.api);
  final Api api;

  @override
  Future<FeedPage> page({required String genre, String? cursor, required int limit}) => api.feedPage(genre: genre, cursor: cursor, limit: limit);

  @override
  Future<FeedGenres> genres() => api.feedGenres();

  @override
  Future<void> vote(String bookId, String? vote) => api.vote(bookId, vote);
}

/// The feed made from `/api/v1/suggestions`, for a server older than `/api/v1/feed`: each page is one of
/// its genres' rows, then a second look at the books not voted on, round and round.
class LegacyFeed extends FeedSource {
  LegacyFeed(this.api);
  final Api api;

  /// Genre label -> the old endpoint's id.
  final Map<String, String> _ids = {};
  final Map<String, FeedItem> _served = {};
  final Map<String, String> _votes = {};
  int _round = 1;

  @override
  Future<FeedGenres> genres() async {
    final feed = await api.feed();
    for (final g in feed.genres) {
      _ids[g.label] = g.id;
    }
    return FeedGenres([for (final g in feed.genres) g.label], const []);
  }

  @override
  Future<FeedPage> page({required String genre, String? cursor, required int limit}) async {
    if (_ids.isEmpty) await genres();
    // The cursor is the place in the queue: the chosen genre (or "For you") first, then every other genre.
    final queue = <String?>[
      if (genre == 'for-you') null else genre,
      for (final label in _ids.keys)
        if (label != genre) label,
    ];
    var at = int.tryParse(cursor ?? '') ?? 0;
    if (cursor == null) {
      _served.clear();
      _round = 1;
    }
    String? divider;
    for (var tries = 0; tries < queue.length + 1; tries++) {
      if (at >= queue.length) {
        // Every row has been shown: a second look at what was not voted on.
        _round++;
        at = 0;
        final again = [
          for (final item in _served.values)
            if (!_votes.containsKey(item.book.id)) item,
        ]..shuffle(math.Random(_round));
        if (again.isNotEmpty) {
          return FeedPage(
            [for (final i in again.take(24)) FeedItem(book: i.book, reason: i.reason, rating: i.rating)],
            '${queue.length}',
            'Worth a second look',
          );
        }
      }
      final label = queue[at];
      final feed = await api.feed(genre: label == null ? null : _ids[label]);
      final items = <FeedItem>[];
      for (final group in feed.groups) {
        for (final book in group.books) {
          if (_served.containsKey(book.id) && _round == 1) continue;
          final item = FeedItem(
            book: book,
            reason: (group.reason?.isNotEmpty ?? false) ? group.reason! : group.title,
            rating: book.best,
            vote: feed.feedback[book.id] == 'more' ? 'up' : null,
          );
          _served[book.id] = item;
          items.add(item);
        }
      }
      if (at > 0) divider ??= queue.first == null ? 'More in ${label ?? 'Bookly'}' : 'Beyond ${queue.first}';
      at++;
      if (items.isNotEmpty) return FeedPage(items, '$at', divider);
    }
    return FeedPage(const [], '$at', divider);
  }

  /// The older server has no ranking to lean on, so the strip shows the book's similar books.
  @override
  Future<List<FeedItem>?> picksLike(Book book) async {
    final books = await api.similar(book.id);
    return [for (final b in books) FeedItem(book: b, reason: 'Like ${book.title}', rating: b.best)];
  }

  @override
  Future<void> vote(String bookId, String? vote) async {
    if (vote == null) {
      _votes.remove(bookId);
    } else {
      _votes[bookId] = vote;
    }
    await api.trainFeed(bookId, switch (vote) {
      'up' => 'more',
      'down' => 'hide',
      _ => null,
    });
  }
}

sealed class FeedEntry {}

/// A book in the feed, as laid out: every ninth one is a full-width pick.
class FeedBook extends FeedEntry {
  FeedBook(this.item, {required this.hero, this.eyebrow, required this.serial});
  final FeedItem item;
  final bool hero;
  final String? eyebrow;

  /// Its place in the feed since it was last emptied, for entrance staggering and keys.
  final int serial;

  /// Shrinking away after a thumbs down.
  bool leaving = false;

  /// Counts thumbs up, so the icon pops each time.
  int pops = 0;
}

/// "Beyond Fantasy" or "Worth a second look".
class FeedDivider extends FeedEntry {
  FeedDivider(this.label, this.sub);
  final String label;
  final String sub;
}

/// "Because you liked …": three picks shown after a liked card; [items] is null while they load.
class FeedStrip {
  FeedStrip(this.title);
  final String title;
  List<FeedItem>? items;
}

class FeedStore extends ChangeNotifier {
  FeedStore(this.session);
  final Session session;

  FeedSource? _source;

  /// Made from the older suggestions, for a server from before the endless feed.
  bool legacy = false;
  List<String> genres = const [];
  List<String> liked = const [];
  String genre = 'for-you';
  final List<FeedEntry> entries = [];
  final Map<String, FeedStrip> strips = {};
  String? _cursor;
  bool loading = false;
  bool failed = false;
  bool started = false;
  int _generation = 0;
  int _count = 0;
  bool _secondLook = false;
  bool _beyond = false;
  bool _disposed = false;

  /// Pages in a row that brought no new books. After two, the feed stops fetching by itself
  /// (so a server with nothing to give is not asked again and again) until "Load more" is pressed.
  int _emptyPages = 0;
  bool get stalled => _emptyPages >= 2;
  Future<void> _queue = Future.value();
  Timer? _tasteTimer;

  int get shown => entries.whereType<FeedBook>().where((e) => !e.leaving).length;

  /// A source given by a test instead of the server.
  @visibleForTesting
  FeedSource? get testSource => null;

  FeedSource? get _api {
    if (_source != null) return _source;
    if (testSource != null) return _source = testSource;
    final api = session.api;
    if (api == null) return null;
    if (kDebugMode && fakeFeed) return _source = FakeFeed();
    return _source = ServerFeed(api);
  }

  /// Runs [job] after the ones before it, so two pages never ask with the same cursor.
  Future<T> _serial<T>(Future<T> Function() job) {
    final result = _queue.then((_) => job());
    _queue = result.then((_) {}, onError: (_) {});
    return result;
  }

  Future<void> start() async {
    if (started) return;
    started = true;
    unawaited(_loadGenres());
    await _reset();
  }

  Future<void> refresh() async {
    unawaited(_loadGenres());
    await _reset();
  }

  Future<void> _loadGenres() async {
    final source = _api;
    if (source == null) return;
    try {
      final g = await source.genres();
      genres = g.genres;
      liked = g.liked;
      _notify();
    } on ApiException catch (e) {
      // An older server: the genres and the first page both find that out, in either order.
      if (e.status == 404 && source is ServerFeed) {
        if (!legacy) _goLegacy();
        await _loadGenres();
      }
    } catch (_) {
      // The chips stay as they were.
    }
  }

  void _goLegacy() {
    final api = session.api;
    if (api == null) return;
    legacy = true;
    _source = LegacyFeed(api);
  }

  Future<void> pickGenre(String value) async {
    if (value == genre) return;
    genre = value;
    await _reset();
  }

  Future<void> _reset() async {
    _generation++;
    entries.clear();
    strips.clear();
    _cursor = null;
    _count = 0;
    _secondLook = false;
    _beyond = false;
    _emptyPages = 0;
    failed = false;
    _notify();
    await loadMore(first: true);
  }

  /// The next page: twelve books first, then eight at a time, for ever.
  Future<void> loadMore({bool first = false, bool manual = false}) async {
    if (loading && !first) return;
    if (manual) _emptyPages = 0;
    final source = _api;
    if (source == null) return;
    final generation = _generation;
    loading = true;
    failed = false;
    _notify();
    try {
      final page = await _serial(() => source.page(genre: genre, cursor: _cursor, limit: entries.isEmpty ? 12 : 8));
      if (generation != _generation) return;
      _cursor = page.nextCursor;
      final before = entries.length;
      _add(page);
      _emptyPages = entries.length > before ? 0 : _emptyPages + 1;
    } on ApiException catch (e) {
      if (generation != _generation) return;
      if (e.status == 404 && source is ServerFeed) {
        if (!legacy) {
          _goLegacy();
          unawaited(_loadGenres());
        }
        loading = false;
        await loadMore(first: true);
        return;
      }
      failed = true;
    } catch (_) {
      if (generation == _generation) failed = true;
    } finally {
      if (generation == _generation) {
        loading = false;
        _notify();
      }
    }
  }

  void _add(FeedPage page) {
    final divider = page.divider;
    if (divider != null && divider.isNotEmpty && entries.isNotEmpty) {
      if (divider.startsWith('Worth')) _secondLook = true;
      if (divider.startsWith('Beyond')) _beyond = true;
      entries.add(FeedDivider(divider, _dividerNote(divider)));
    }
    final seen = {for (final e in entries.whereType<FeedBook>()) e.item.book.id};
    for (final item in page.items) {
      if (item.vote == 'down' || seen.contains(item.book.id)) continue;
      seen.add(item.book.id);
      final hero = _count % 9 == 0;
      entries.add(FeedBook(item, hero: hero, eyebrow: hero ? _eyebrow() : null, serial: _count));
      _count++;
    }
  }

  String _eyebrow() {
    if (_secondLook) return 'Second look';
    if (genre == 'for-you' || _beyond) return 'Top pick for you';
    return 'Top pick in $genre';
  }

  String _dividerNote(String divider) {
    if (divider.startsWith('Beyond ')) {
      final g = divider.substring(7);
      return 'That was every $g pick. More books, ranked by your taste.';
    }
    if (divider.startsWith('Worth')) return 'The books you haven’t rated yet, re-ranked with your latest thumbs.';
    return 'More books, ranked by your taste.';
  }

  /// Thumbs up: more like it, with three picks right under it. Pressed again, the like is taken back.
  Future<void> like(FeedBook entry) async {
    final book = entry.item.book;
    if (entry.item.vote == 'up') {
      entry.item.vote = null;
      strips.remove(book.id);
      _notify();
      showToast('Like removed from ${book.title}');
      await _vote(book.id, null);
      return;
    }
    entry.item.vote = 'up';
    entry.pops++;
    final strip = FeedStrip('Because you liked ${book.title}');
    strips[book.id] = strip;
    _notify();
    showToast('More like ${book.title} coming up');
    await _vote(book.id, 'up');
    _tasteSoon();
    final source = _api;
    if (source == null) return;
    final generation = _generation;
    try {
      var picks = await source.picksLike(book);
      if (picks == null) {
        final page = await _serial(() => source.page(genre: genre, cursor: _cursor, limit: 3));
        if (generation != _generation) return;
        _cursor = page.nextCursor;
        picks = page.items;
      }
      if (generation != _generation) return;
      final inFeed = {for (final e in entries.whereType<FeedBook>()) e.item.book.id};
      strip.items = [
        for (final i in picks)
          if (!inFeed.contains(i.book.id) && i.book.id != book.id) i,
      ].take(3).toList();
      if (strip.items!.isEmpty) strips.remove(book.id);
    } catch (_) {
      strips.remove(book.id);
    }
    _notify();
  }

  /// Thumbs down: the card shrinks away and the book is hidden, with Undo in the toast.
  Future<void> dislike(FeedBook entry, {Duration leave = const Duration(milliseconds: 300)}) async {
    final book = entry.item.book;
    final before = entry.item.vote;
    final strip = strips.remove(book.id);
    entry.leaving = true;
    entry.item.vote = 'down';
    _notify();
    final index = entries.indexOf(entry);
    Timer(leave, () {
      if (entry.leaving) {
        entries.remove(entry);
        _notify();
      }
    });
    showToast(
      'Hidden ${book.title}. Fewer like it.',
      undo: () {
        entry.leaving = false;
        entry.item.vote = before;
        if (!entries.contains(entry)) entries.insert(math.min(index < 0 ? entries.length : index, entries.length), entry);
        if (strip != null && before == 'up') strips[book.id] = strip;
        _notify();
        unawaited(_vote(book.id, before));
        showToast('${book.title} is back');
        _tasteSoon();
      },
    );
    await _vote(book.id, 'down');
    _tasteSoon();
  }

  Future<void> _vote(String bookId, String? vote) async {
    try {
      await _api?.vote(bookId, vote);
    } catch (_) {
      showToast('That vote could not be saved. Check the connection.');
    }
  }

  /// The "Tuned to your taste" chips follow the votes, a moment after the last one.
  void _tasteSoon() {
    _tasteTimer?.cancel();
    _tasteTimer = Timer(const Duration(milliseconds: 900), () => unawaited(_loadGenres()));
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _tasteTimer?.cancel();
    super.dispose();
  }
}

// --- manga read on this phone ------------------------------------------------------------------

/// A manga or comic volume opened on this phone, remembered for the home card and the Library.
class MangaRecord {
  MangaRecord({required this.book, required this.pages, required this.page, required this.rightToLeft, required this.version, required this.at});

  factory MangaRecord.fromJson(Map<String, dynamic> j) => MangaRecord(
    book: Book.fromJson(j['book'] as Map<String, dynamic>),
    pages: (j['pages'] as num).toInt(),
    page: (j['page'] as num).toInt(),
    rightToLeft: j['rtl'] as bool? ?? true,
    version: (j['version'] as num? ?? 0).toInt(),
    at: DateTime.tryParse(j['at'] as String? ?? '') ?? DateTime.now(),
  );

  final Book book;
  final int pages;
  int page;
  bool rightToLeft;
  final int version;
  DateTime at;

  MangaVolume get volume => MangaVolume.fromJson({'pages': pages, 'page': page, 'direction': rightToLeft ? 'rtl' : 'ltr', 'version': version});

  Map<String, dynamic> toJson() => {
    'book': {'id': book.id, 'title': book.title, 'authors': book.authors, 'coverUrl': book.coverUrl},
    'pages': pages,
    'page': page,
    'rtl': rightToLeft,
    'version': version,
    'at': at.toIso8601String(),
  };
}

class MangaShelf extends ChangeNotifier {
  static const _key = 'manga:recent';
  List<MangaRecord> records = [];

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    try {
      final raw = prefs.getString(_key);
      if (raw != null) records = [for (final r in jsonDecode(raw) as List) MangaRecord.fromJson(r as Map<String, dynamic>)];
    } catch (_) {
      records = [];
    }
    notifyListeners();
  }

  MangaRecord? get latest => records.firstOrNull;

  /// Takes in the volumes the server knows of: the page reached there wins (it is saved as you read),
  /// and a volume never opened on this phone joins the list after the ones read here.
  Future<void> mergeServer(List<ShelfBook> books) async {
    var changed = false;
    for (final sb in books) {
      final volume = sb.manga;
      if (volume == null) continue;
      final rtl = volume.rightToLeft;
      final known = records.where((r) => r.book.id == sb.book.id).firstOrNull;
      if (known == null) {
        records.add(MangaRecord(book: sb.book, pages: volume.pages, page: volume.page, rightToLeft: rtl, version: volume.version, at: DateTime(2000)));
        changed = true;
      } else if (known.page != volume.page || known.rightToLeft != rtl) {
        known.page = volume.page;
        known.rightToLeft = rtl;
        changed = true;
      }
    }
    if (!changed) return;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_key, jsonEncode([for (final r in records) r.toJson()]));
  }

  Future<void> remember(Book book, MangaVolume volume, {required int page, required bool rightToLeft}) async {
    records.removeWhere((r) => r.book.id == book.id);
    records.insert(0, MangaRecord(book: book, pages: volume.pages, page: page, rightToLeft: rightToLeft, version: volume.version, at: DateTime.now()));
    if (records.length > 12) records = records.sublist(0, 12);
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_key, jsonEncode([for (final r in records) r.toJson()]));
  }
}

/// Hands the signed-in stores to every screen of the tabs.
class Stores extends InheritedWidget {
  const Stores({super.key, required this.shelf, required this.feed, required this.manga, required this.goTab, required super.child});
  final ShelfStore shelf;
  final FeedStore feed;
  final MangaShelf manga;

  /// Switches the bottom tab: 0 Home, 1 Search, 2 Library, 3 Me.
  final ValueChanged<int> goTab;

  static Stores of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<Stores>()!;

  @override
  bool updateShouldNotify(Stores oldWidget) => false;
}
