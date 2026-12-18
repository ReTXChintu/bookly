import 'dart:convert';

import 'package:http/http.dart' as http;

/// A failure worth showing to the user as-is.
class ApiException implements Exception {
  ApiException(this.message, {this.status});
  final String message;
  final int? status;

  /// The saved sign-in is no longer accepted.
  bool get signedOut => status == 401;

  @override
  String toString() => message;
}

class Rating {
  Rating(this.average, this.count);
  final double average;
  final int count;
}

const ratingSourceNames = {'google': 'Google Books', 'openlibrary': 'Open Library'};

class Book {
  Book.fromJson(Map<String, dynamic> j)
    : id = j['id'] as String,
      title = j['title'] as String? ?? 'Untitled',
      subtitle = j['subtitle'] as String?,
      authors = (j['authors'] as List? ?? []).cast<String>(),
      description = j['description'] as String?,
      coverUrl = j['coverUrl'] as String?,
      published = j['published'] as String?,
      pageCount = (j['pageCount'] as num?)?.toInt(),
      categories = (j['categories'] as List? ?? []).cast<String>(),
      ratings = (j['ratings'] as Map<String, dynamic>? ?? {}).map(
        (source, r) => MapEntry(source, Rating((r['average'] as num).toDouble(), (r['count'] as num).toInt())),
      );

  final String id;
  final String title;
  final String? subtitle;
  final List<String> authors;
  final String? description;
  final String? coverUrl;
  final String? published;
  final int? pageCount;
  final List<String> categories;
  final Map<String, Rating> ratings;

  String get authorLine => authors.isEmpty ? 'Unknown author' : authors.join(', ');
  String? get year => published == null || published!.length < 4 ? null : published!.substring(0, 4);

  /// The rating with the most votes behind it.
  Rating? get bestRating {
    final all = ratings.values.toList()..sort((a, b) => b.count.compareTo(a.count));
    return all.isEmpty ? null : all.first;
  }
}

class ShelfEntry {
  ShelfEntry.fromJson(Map<String, dynamic> j)
    : status = j['status'] as String,
      owned = j['owned'] as bool? ?? false,
      myRating = (j['myRating'] as num?)?.toInt(),
      notes = j['notes'] as String?,
      progress = (j['progress'] as num? ?? 0).toDouble();

  /// want | reading | read | library
  final String status;
  final bool owned;
  final int? myRating;
  final String? notes;

  /// 0 to 1
  final double progress;
}

/// One book on the shelves screen.
class ShelfBook {
  ShelfBook.fromJson(Map<String, dynamic> j)
    : book = Book.fromJson(j),
      shelf = ShelfEntry.fromJson(j['shelf'] as Map<String, dynamic>),
      hasAudio = ((j['audio'] as Map<String, dynamic>?)?['tracksReady'] as num? ?? 0) > 0;

  final Book book;
  final ShelfEntry shelf;
  final bool hasAudio;
}

class DigestSource {
  DigestSource(this.title, this.url);
  final String title;
  final String url;
}

class Digest {
  Digest.fromJson(Map<String, dynamic> j)
    : summary = j['summary'] as String? ?? '',
      praise = (j['praise'] as List? ?? []).cast<String>(),
      complaints = (j['complaints'] as List? ?? []).cast<String>(),
      bestFor = j['bestFor'] as String? ?? '',
      sources = (j['sources'] as List? ?? []).map((s) => DigestSource(s['title'] as String, s['url'] as String)).toList();

  final String summary;
  final List<String> praise;
  final List<String> complaints;
  final String bestFor;
  final List<DigestSource> sources;
}

class Track {
  Track.fromJson(Map<String, dynamic> j)
    : index = (j['index'] as num).toInt(),
      title = j['title'] as String,
      seconds = (j['seconds'] as num).toDouble(),
      hasText = j['hasText'] as bool? ?? false,
      version = (j['version'] as num? ?? 0).toInt();

  final int index;
  final String title;
  final double seconds;

  /// The track comes with its text and timings, for read-along.
  final bool hasText;

  /// Changes when the track is narrated again, so a downloaded copy can tell it is out of date.
  final int version;
}

/// One sentence of a track: where it sits in its paragraph's text and when it is spoken.
class Sentence {
  const Sentence(this.paragraph, this.from, this.to, this.start, this.end);
  final int paragraph;
  final int from;
  final int to;
  final double start;
  final double end;
}

class ParagraphText {
  const ParagraphText(this.text, this.heading, this.firstSentence, this.sentenceCount);
  final String text;
  final bool heading;

  /// Position of this paragraph's first sentence in [TrackText.sentences].
  final int firstSentence;
  final int sentenceCount;
}

/// A track's text with the moment each sentence is spoken, as the narration job writes it.
class TrackText {
  TrackText.fromJson(Map<String, dynamic> j) {
    for (final raw in j['paragraphs'] as List) {
      final p = raw as Map<String, dynamic>;
      final first = sentences.length;
      for (final s in p['sentences'] as List) {
        final v = s as List;
        sentences.add(Sentence(paragraphs.length, (v[0] as num).toInt(), (v[1] as num).toInt(), (v[2] as num).toDouble(), (v[3] as num).toDouble()));
      }
      paragraphs.add(ParagraphText(p['text'] as String, p['heading'] as bool? ?? false, first, sentences.length - first));
    }
  }

  final List<ParagraphText> paragraphs = [];
  final List<Sentence> sentences = [];

  /// The sentence being spoken at [seconds]: the last one that has started. -1 before the first.
  int sentenceAt(double seconds) {
    var low = 0, high = sentences.length - 1, found = -1;
    while (low <= high) {
      final middle = (low + high) >> 1;
      if (sentences[middle].start <= seconds + 0.05) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return found;
  }

  String sentenceText(int i) => paragraphs[sentences[i].paragraph].text.substring(sentences[i].from, sentences[i].to);
}

class AudioStatus {
  AudioStatus.fromJson(Map<String, dynamic> j)
    : state = j['state'] as String,
      model = j['model'] as String?,
      percent = (j['percent'] as num? ?? 0).toInt(),
      tracksReady = (j['tracksReady'] as num? ?? 0).toInt(),
      tracksTotal = (j['tracksTotal'] as num? ?? 0).toInt(),
      minutesLeft = (j['minutesLeft'] as num?)?.toInt(),
      error = j['error'] as String?;

  /// none | queued | running | done | failed | cancelled
  final String state;

  /// The narrator: heart, emma, original or turbo.
  final String? model;

  /// The narrator's name when the voice has one ("Heart"), for "Heart is reading".
  String? get voiceName => switch (model) {
    'heart' => 'Heart',
    'emma' => 'Emma',
    _ => null,
  };
  final int percent;
  final int tracksReady;
  final int tracksTotal;
  final int? minutesLeft;
  final String? error;

  bool get narrating => state == 'queued' || state == 'running';
}

/// Where playback should begin, and when that position was recorded.
class StartPoint {
  StartPoint(this.track, this.position, this.updatedAt);
  final int track;
  final double position;
  final DateTime updatedAt;
}

/// One source's rating of a book ("Apple Books: 4.5 from 8,104 readers").
class SourceRating {
  SourceRating.fromJson(Map<String, dynamic> j)
    : name = j['name'] as String,
      average = (j['average'] as num).toDouble(),
      count = (j['count'] as num).toInt(),
      url = j['url'] as String?;

  final String name;
  final double average;
  final int count;
  final String? url;
}

/// A review written by a reader.
class ReaderReview {
  ReaderReview.fromJson(Map<String, dynamic> j)
    : sourceName = j['sourceName'] as String? ?? '',
      author = j['author'] as String? ?? 'A reader',
      title = j['title'] as String?,
      text = j['text'] as String,
      rating = (j['rating'] as num?)?.toInt(),
      date = j['date'] == null ? null : DateTime.tryParse(j['date'] as String),
      spoiler = j['spoiler'] as bool? ?? false;

  final String sourceName;
  final String author;
  final String? title;
  final String text;
  final int? rating;
  final DateTime? date;

  /// The reviewer marked it as giving away the story: shown only when asked for.
  final bool spoiler;
}

/// A review in the press (the New York Times).
class CriticReview {
  CriticReview.fromJson(Map<String, dynamic> j)
    : sourceName = j['sourceName'] as String? ?? 'The New York Times',
      headline = j['headline'] as String? ?? 'Review',
      byline = j['byline'] as String?,
      date = j['date'] == null ? null : DateTime.tryParse(j['date'] as String),
      summary = j['summary'] as String?,
      url = j['url'] as String;

  final String sourceName;
  final String headline;
  final String? byline;
  final DateTime? date;
  final String? summary;
  final String url;
}

/// The book's run on the New York Times best-seller lists.
class Bestseller {
  Bestseller.fromJson(Map<String, dynamic> j)
    : weeks = (j['weeks'] as num).toInt(),
      bestRank = (j['bestRank'] as num).toInt(),
      lists = [for (final l in j['lists'] as List? ?? []) l as String],
      firstDate = j['firstDate'] == null ? null : DateTime.tryParse(j['firstDate'] as String);

  final int weeks;
  final int bestRank;
  final List<String> lists;
  final DateTime? firstDate;
}

/// A comment quoted from a Reddit thread.
class RedditQuote {
  RedditQuote.fromJson(Map<String, dynamic> j)
    : author = j['author'] as String? ?? '',
      text = j['text'] as String,
      score = (j['score'] as num?)?.toInt() ?? 0;

  final String author;
  final String text;
  final int score;
}

/// A Reddit thread about the book.
class Discussion {
  Discussion.fromJson(Map<String, dynamic> j)
    : subreddit = j['subreddit'] as String? ?? '',
      title = j['title'] as String,
      url = j['url'] as String,
      score = (j['score'] as num?)?.toInt() ?? 0,
      comments = (j['comments'] as num?)?.toInt() ?? 0,
      date = j['date'] == null ? null : DateTime.tryParse(j['date'] as String),
      quotes = [for (final q in j['quotes'] as List? ?? []) RedditQuote.fromJson(q as Map<String, dynamic>)];

  final String subreddit;
  final String title;
  final String url;
  final int score;
  final int comments;
  final DateTime? date;
  final List<RedditQuote> quotes;
}

/// What critics said: the reception section of the book's Wikipedia article.
class Reception {
  Reception.fromJson(Map<String, dynamic> j)
    : article = j['article'] as String,
      url = j['url'] as String,
      paragraphs = [
        for (final p in j['paragraphs'] as List) (heading: (p as Map<String, dynamic>)['heading'] as String?, text: p['text'] as String),
      ];

  final String article;
  final String url;
  final List<({String? heading, String text})> paragraphs;
}

/// What other people think of a book, gathered by the server from free sources.
class Opinions {
  Opinions.fromJson(Map<String, dynamic> j)
    : ratings = [for (final r in j['ratings'] as List? ?? []) SourceRating.fromJson(r as Map<String, dynamic>)],
      reviews = [for (final r in j['reviews'] as List? ?? []) ReaderReview.fromJson(r as Map<String, dynamic>)],
      reception = j['reception'] == null ? null : Reception.fromJson(j['reception'] as Map<String, dynamic>),
      reviewsUrl = j['reviewsUrl'] as String?,
      reviewLinks = [
        for (final l in j['reviewLinks'] as List? ?? []) (name: (l as Map<String, dynamic>)['name'] as String, url: l['url'] as String),
      ],
      critics = [for (final c in j['critics'] as List? ?? []) CriticReview.fromJson(c as Map<String, dynamic>)],
      bestseller = j['bestseller'] == null ? null : Bestseller.fromJson(j['bestseller'] as Map<String, dynamic>),
      discussions = [for (final d in j['discussions'] as List? ?? []) Discussion.fromJson(d as Map<String, dynamic>)],
      wantToRead = ((j['readers'] as Map<String, dynamic>?)?['wantToRead'] as num?)?.toInt(),
      reading = ((j['readers'] as Map<String, dynamic>?)?['reading'] as num?)?.toInt(),
      read = ((j['readers'] as Map<String, dynamic>?)?['read'] as num?)?.toInt();

  /// The source with the most ratings first.
  final List<SourceRating> ratings;
  final List<ReaderReview> reviews;
  final Reception? reception;
  final String? reviewsUrl;

  /// Where the reader reviews can be read in full, one link a source (empty from older servers).
  final List<({String name, String url})> reviewLinks;

  /// The New York Times's reviews, newest first, and its best-seller run.
  final List<CriticReview> critics;
  final Bestseller? bestseller;

  /// Reddit threads about the book, the most talked-about first.
  final List<Discussion> discussions;

  /// Open Library readers who want to read it, are reading it, and have read it.
  final int? wantToRead;
  final int? reading;
  final int? read;
}

/// One book of a series, in the order the series runs.
class SeriesBook {
  SeriesBook.fromJson(Map<String, dynamic> j)
    : id = j['id'] as String?,
      position = j['position'] as String?,
      current = j['current'] as bool? ?? false,
      next = j['next'] as bool? ?? false,
      status = j['status'] as String?,
      book = Book.fromJson({...j, 'id': j['id'] ?? 'series:${j['title']}', 'published': j['year']});

  /// The Bookly book id; null when the book could not be found in the catalogue, so it has no screen.
  final String? id;

  /// Its place in the series: "1", "2", "0.5"; null for books outside the numbered run.
  final String? position;

  /// The book whose screen this is.
  final bool current;

  /// The one to read next.
  final bool next;

  /// The owner's shelf it is on: want | reading | read | library.
  final String? status;

  /// Title, authors, cover, year and ratings, for the usual cover and rating widgets.
  final Book book;
}

/// The series a book is in, as the server found it (Wikidata, or Open Library's editions).
class SeriesInfo {
  SeriesInfo.fromJson(Map<String, dynamic> j)
    : name = j['name'] as String,
      source = j['source'] as String? ?? 'wikidata',
      url = j['url'] as String?,
      numbered = j['order'] == 'number',
      total = (j['total'] as num? ?? 0).toInt(),
      position = j['position'] as String?,
      nextLabel = j['nextLabel'] as String?,
      books = [for (final b in j['books'] as List? ?? []) SeriesBook.fromJson(b as Map<String, dynamic>)];

  final String name;
  final String source;
  final String? url;

  /// The source numbers the books; otherwise they are in order of publication.
  final bool numbered;

  /// How many books have a whole number.
  final int total;

  /// This book's place, "2".
  final String? position;

  /// "Read next" or "Start here", for the book marked [SeriesBook.next].
  final String? nextLabel;
  final List<SeriesBook> books;

  String get sourceName => source == 'wikidata' ? 'Wikidata' : 'Open Library';

  /// "Book 2 of 9 in The Expanse".
  String get line => position == null
      ? 'Part of $name'
      : numbered
      ? 'Book $position of $total in $name'
      : 'Book $position in $name';
}

/// A book's manga or comic volume: one archive of page pictures, read in the page reader.
class MangaVolume {
  MangaVolume.fromJson(Map<String, dynamic> j)
    : pages = (j['pages'] as num).toInt(),
      rightToLeft = j['direction'] != 'ltr',
      page = (j['page'] as num? ?? 1).toInt(),
      version = (j['version'] as num? ?? 0).toInt();

  final int pages;

  /// Manga reads right to left; most comics left to right. Remembered per book on the server.
  final bool rightToLeft;

  /// The page the reader is on, from 1.
  final int page;

  /// Changes when the volume is replaced, so pages cached from the old one are not shown.
  final int version;
}

/// Everything shown on a book's screen.
class BookDetail {
  BookDetail.fromJson(this.raw)
    : book = Book.fromJson(raw['book'] as Map<String, dynamic>),
      shelf = raw['shelf'] == null ? null : ShelfEntry.fromJson(raw['shelf'] as Map<String, dynamic>),
      digest = raw['digest'] == null ? null : Digest.fromJson(raw['digest'] as Map<String, dynamic>),
      digestAvailable = raw['digestAvailable'] as bool? ?? false,
      opinions = raw['opinions'] == null ? null : Opinions.fromJson(raw['opinions'] as Map<String, dynamic>),
      series = raw['series'] == null ? null : SeriesInfo.fromJson(raw['series'] as Map<String, dynamic>),
      manga = raw['manga'] == null ? null : MangaVolume.fromJson(raw['manga'] as Map<String, dynamic>),
      audio = AudioStatus.fromJson(raw['audio']['status'] as Map<String, dynamic>),
      tracks = (raw['audio']['tracks'] as List).map((t) => Track.fromJson(t as Map<String, dynamic>)).toList(),
      start = raw['audio']['start'] == null
          ? null
          : StartPoint(
              (raw['audio']['start']['track'] as num).toInt(),
              (raw['audio']['start']['position'] as num).toDouble(),
              DateTime.parse(raw['audio']['start']['updatedAt'] as String),
            );

  /// The server's JSON, kept so a downloaded book can be reopened offline.
  final Map<String, dynamic> raw;
  final Book book;
  final ShelfEntry? shelf;
  final Digest? digest;
  final bool digestAvailable;

  /// Ratings, reader reviews and critics' reception; null when the server has none yet.
  final Opinions? opinions;

  /// The series the book is in; null when it is in none, or the server has not looked it up yet.
  final SeriesInfo? series;

  /// The book's manga or comic volume; null when it has none (or the server is older).
  final MangaVolume? manga;
  final AudioStatus audio;
  final List<Track> tracks;
  final StartPoint? start;
}

/// One of an author's books, with how many Open Library readers shelved it and the owner's shelf.
class AuthorWork {
  AuthorWork.fromJson(Map<String, dynamic> j)
    : book = Book.fromJson(j),
      readers = (j['readers'] as num? ?? 0).toInt(),
      status = j['status'] as String?;

  final Book book;
  final int readers;
  final String? status;
}

/// An author's screen: name, photo, a short biography and their books.
class AuthorPage {
  AuthorPage.fromJson(Map<String, dynamic> j)
    : key = j['key'] as String,
      name = j['name'] as String,
      years = j['years'] as String?,
      photoUrl = j['photoUrl'] as String?,
      bio = j['bio'] as String?,
      bioSourceName = (j['bioSource'] as Map<String, dynamic>?)?['name'] as String?,
      bioSourceUrl = (j['bioSource'] as Map<String, dynamic>?)?['url'] as String?,
      openLibraryUrl = j['openLibraryUrl'] as String?,
      sort = j['sort'] as String? ?? 'readers',
      onShelves = (j['onShelves'] as num? ?? 0).toInt(),
      works = [for (final w in j['works'] as List? ?? []) AuthorWork.fromJson(w as Map<String, dynamic>)];

  /// Open Library author key, OL79034A.
  final String key;
  final String name;

  /// "1920–1986".
  final String? years;
  final String? photoUrl;
  final String? bio;
  final String? bioSourceName;
  final String? bioSourceUrl;
  final String? openLibraryUrl;

  /// readers | rating
  final String sort;
  final int onShelves;
  final List<AuthorWork> works;
}

/// One row of the home feed: books suggested for a stated reason.
class SuggestionGroup {
  SuggestionGroup.fromJson(Map<String, dynamic> j)
    : title = j['title'] as String,
      reason = j['reason'] as String?,
      books = [for (final b in j['books'] as List) Book.fromJson(b as Map<String, dynamic>)];

  final String title;
  final String? reason;
  final List<Book> books;
}

/// The home feed as the server works it out: the rows, the genres it can be narrowed to, which
/// genre is shown, how many books are hidden, and what the reader already said about the books shown.
class Feed {
  Feed.fromJson(Map<String, dynamic> j)
    : groups = [for (final g in j['groups'] as List? ?? []) SuggestionGroup.fromJson(g as Map<String, dynamic>)],
      genres = [for (final g in j['genres'] as List? ?? []) (id: (g as Map<String, dynamic>)['id'] as String, label: g['label'] as String)],
      genre = j['genre'] as String?,
      hidden = (j['hidden'] as num? ?? 0).toInt(),
      feedback = {for (final e in (j['feedback'] as Map<String, dynamic>? ?? {}).entries) e.key: e.value as String};

  final List<SuggestionGroup> groups;
  final List<({String id, String label})> genres;
  final String? genre;
  int hidden;

  /// Book id -> "more" or "hide".
  final Map<String, String> feedback;
}

class SearchResult {
  SearchResult(this.books, this.notices);
  final List<Book> books;
  final List<String> notices;
}

/// Turns what someone typed ("192.168.1.5:3000") into a base URL.
String normaliseServer(String input) {
  var url = input.trim();
  if (url.isEmpty) return url;
  if (!url.contains('://')) url = 'http://$url';
  while (url.endsWith('/')) {
    url = url.substring(0, url.length - 1);
  }
  return url;
}

class Api {
  Api(this.baseUrl, this.token);

  final String baseUrl;
  final String token;

  static const _quick = Duration(seconds: 20);
  // Claude reads the web before answering, which takes about a minute.
  static const _slow = Duration(minutes: 4);

  static Future<String> login(String baseUrl, String password) async {
    final response = await _send(
      () => http
          .post(Uri.parse('$baseUrl/api/v1/login'), headers: {'Content-Type': 'application/json'}, body: jsonEncode({'password': password}))
          .timeout(_quick),
    );
    return _json(response)['token'] as String;
  }

  Map<String, String> get _headers => {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'};

  static Future<http.Response> _send(Future<http.Response> Function() request) async {
    try {
      return await request();
    } on ApiException {
      rethrow;
    } catch (_) {
      throw ApiException('Could not reach the Bookly server. Check the address and that this phone is on the same network or Tailscale.');
    }
  }

  static Map<String, dynamic> _json(http.Response response) {
    Map<String, dynamic> body;
    try {
      body = jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>;
    } catch (_) {
      throw ApiException('That address did not answer like a Bookly server.', status: response.statusCode);
    }
    if (response.statusCode >= 400) {
      throw ApiException(body['error'] as String? ?? 'The server returned an error (${response.statusCode}).', status: response.statusCode);
    }
    return body;
  }

  Future<Map<String, dynamic>> _get(String path) async => _json(await _send(() => http.get(Uri.parse('$baseUrl$path'), headers: _headers).timeout(_quick)));

  Future<Map<String, dynamic>> _write(String method, String path, Object body, {Duration timeout = _quick}) async {
    final uri = Uri.parse('$baseUrl$path');
    final encoded = jsonEncode(body);
    return _json(
      await _send(
        () => (method == 'PUT' ? http.put(uri, headers: _headers, body: encoded) : http.post(uri, headers: _headers, body: encoded)).timeout(timeout),
      ),
    );
  }

  Future<List<ShelfBook>> shelf() async {
    final data = await _get('/api/v1/shelf');
    return (data['books'] as List).map((b) => ShelfBook.fromJson(b as Map<String, dynamic>)).toList();
  }

  Future<SearchResult> search(String query) async {
    final data = await _get('/api/v1/search?q=${Uri.encodeQueryComponent(query)}');
    return SearchResult((data['books'] as List).map((b) => Book.fromJson(b as Map<String, dynamic>)).toList(), (data['notices'] as List? ?? []).cast<String>());
  }

  /// Trades the one-use code from a Google sign-in (bookly://auth?code=...) for a sign-in token.
  static Future<String> googleCode(String baseUrl, String code) async {
    final data = _json(await _send(
      () => http
          .post(Uri.parse('$baseUrl/api/v1/auth/google'), headers: {'Content-Type': 'application/json'}, body: jsonEncode({'code': code}))
          .timeout(_quick),
    ));
    final token = data['token'];
    if (token is! String) throw ApiException('Google sign-in did not finish. Try again.');
    return token;
  }

  /// The home feed: books suggested from what is on the shelves.
  Future<Feed> feed({String? genre}) async =>
      Feed.fromJson(await _get(genre == null ? '/api/v1/suggestions' : '/api/v1/suggestions?genre=${Uri.encodeQueryComponent(genre)}'));

  /// [kind] is "more", "hide", or null to take either back.
  Future<void> trainFeed(String bookId, String? kind) async {
    await _write('POST', '/api/v1/suggestions/feedback', {'bookId': bookId, 'kind': kind});
  }

  Future<void> showHidden() async {
    await _write('POST', '/api/v1/suggestions/feedback', {'clearHidden': true});
  }

  /// "Similar books" for a book page; the first look-up for a book can take a few seconds.
  Future<List<Book>> similar(String id) async {
    final data = await _send(() => http.get(Uri.parse('$baseUrl/api/v1/books/$id/similar'), headers: _headers).timeout(const Duration(seconds: 45)));
    return [for (final b in _json(data)['books'] as List? ?? []) Book.fromJson(b as Map<String, dynamic>)];
  }

  Future<BookDetail> book(String id) async => BookDetail.fromJson(await _get('/api/v1/books/$id'));

  /// An author's page. [nameOrKey] is an Open Library key or the name as a book gives it;
  /// [bookId] says which book it came from, to pick the right author of that name.
  Future<AuthorPage> author(String nameOrKey, {String? bookId, String sort = 'readers'}) async {
    final query = [if (bookId != null) 'book=${Uri.encodeQueryComponent(bookId)}', if (sort != 'readers') 'sort=$sort'].join('&');
    final data = await _get('/api/v1/authors/${Uri.encodeComponent(nameOrKey)}${query.isEmpty ? '' : '?$query'}');
    return AuthorPage.fromJson(data['author'] as Map<String, dynamic>);
  }

  /// [change] may hold status, progress (0 to 1), rating (1 to 5, 0 clears), notes, or remove: true.
  Future<BookDetail> updateShelf(String id, Map<String, Object?> change) async => BookDetail.fromJson(await _write('POST', '/api/v1/books/$id/shelf', change));

  Future<BookDetail> writeDigest(String id) async => BookDetail.fromJson(await _write('POST', '/api/v1/books/$id/digest', {}, timeout: _slow));

  Future<void> saveListening(String id, int track, double position) async {
    await _write('PUT', '/api/v1/books/$id/listening', {'track': track, 'position': position});
  }

  /// Remembers the page reached in a manga or comic volume (from 1), and the reading direction.
  Future<void> saveMangaPage(String id, int page, {required bool rightToLeft}) async {
    await _write('PUT', '/api/v1/books/$id/manga', {'page': page, 'direction': rightToLeft ? 'rtl' : 'ltr'});
  }

  /// One page of a book's volume, from 1. The token rides in the URL so the address alone loads it,
  /// and the version makes it the image cache's key for that file.
  Uri mangaPageUri(String bookId, int page, {int version = 0}) =>
      Uri.parse('$baseUrl/api/manga/$bookId/$page?token=${Uri.encodeQueryComponent(token)}&v=$version');

  /// The token rides in the URL because the audio player cannot send headers.
  Uri audioUri(String bookId, int track, {int version = 0}) =>
      Uri.parse('$baseUrl/api/audio/$bookId/$track?token=${Uri.encodeQueryComponent(token)}&v=$version');

  Uri textUri(String bookId, int track, {int version = 0}) => Uri.parse('$baseUrl/api/audio/$bookId/$track/text?v=$version');

  /// The raw JSON of a track's text and timings.
  Future<String> trackTextJson(String bookId, Track track) async {
    final response = await _send(() => http.get(textUri(bookId, track.index, version: track.version), headers: _headers).timeout(_quick));
    if (response.statusCode != 200) throw ApiException('The text of this chapter could not be loaded.', status: response.statusCode);
    return utf8.decode(response.bodyBytes);
  }
}
