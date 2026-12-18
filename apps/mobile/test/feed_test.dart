import 'package:bookly/api.dart';
import 'package:bookly/screens/feed_widgets.dart';
import 'package:bookly/session.dart';
import 'package:bookly/stores.dart';
import 'package:flutter_test/flutter_test.dart';

Book _book(String id, {Map<String, dynamic>? ratings, Map<String, dynamic>? best}) => Book.fromJson({
  'id': id,
  'title': 'Book $id',
  'authors': ['Someone'],
  'ratings': ?ratings,
  'bestRating': ?best,
});

/// A feed source that hands out numbered books, for the store's own logic.
class _Numbers implements FeedSource {
  int served = 0;
  final votes = <String, String?>{};

  @override
  Future<FeedGenres> genres() async => FeedGenres(['Fantasy', 'Mystery'], const []);

  @override
  Future<FeedPage> page({required String genre, String? cursor, required int limit}) async {
    final from = int.tryParse(cursor ?? '') ?? 0;
    served += limit;
    return FeedPage(
      [for (var i = from; i < from + limit; i++) FeedItem(book: _book('b$i'), reason: 'Popular in $genre')],
      '${from + limit}',
      from == 20 ? 'Worth a second look' : null,
    );
  }

  @override
  Future<void> vote(String bookId, String? vote) async => votes[bookId] = vote;
}

void main() {
  test('the best rating is the highest average, from the server or the ratings', () {
    final fromRatings = _book(
      'a',
      ratings: {
        'google': {'average': 4.5, 'count': 2},
        'openlibrary': {'average': 3.84, 'count': 507},
      },
    ).best!;
    expect(fromRatings.average, 4.5);
    expect(fromRatings.name, 'Google Books');
    expect(fromRatings.few, isTrue);

    final fromServer = _book('b', best: {'average': 4.5, 'count': 8104, 'source': 'apple', 'name': 'Apple Books', 'few': false}).best!;
    expect(fromServer.name, 'Apple Books');
    expect(fromServer.few, isFalse);
    expect(_book('c').best, isNull);
  });

  test('words are found by time within their sentence', () {
    final text = TrackText.fromJson({
      'paragraphs': [
        {
          'text': 'The boy was Santiago. Dusk was falling.',
          'sentences': [
            [0, 21, 0.0, 2.0],
            [22, 39, 2.0, 4.0],
          ],
          'words': [
            [0, 3, 0.0, 0.3],
            [4, 7, 0.3, 0.6],
            [22, 26, 2.0, 2.4],
            [27, 30, 2.4, 2.8],
          ],
        },
      ],
    });
    final p = text.paragraphs.first;
    expect(p.wordAt(0.4, 0, 21)?.from, 4);
    expect(p.wordAt(2.5, 22, 39)?.from, 27);
    expect(p.wordAt(1.9, 22, 39), isNull);
  });

  testWidgets('the feed lays out a full-width pick every ninth book, pairs, and a strip after a liked card', (tester) async {
    final source = _Numbers();
    final feed = TestFeed(source);
    await feed.loadMore(first: true);
    expect(feed.entries.whereType<FeedBook>().length, 12);
    var rows = layoutFeed(feed);
    expect(rows.first, isA<HeroRow>());
    expect(rows[1], isA<PairRow>());
    expect((rows[1] as PairRow).cards.length, 2);

    await feed.loadMore();
    await feed.loadMore();
    expect(feed.entries.whereType<FeedDivider>().single.label, 'Worth a second look');
    expect(feed.entries.whereType<FeedBook>().where((b) => b.hero).length, 4);

    final liked = (rows[1] as PairRow).cards.first;
    await feed.like(liked);
    expect(source.votes[liked.item.book.id], 'up');
    rows = layoutFeed(feed);
    final at = rows.indexWhere((r) => r is PairRow && r.cards.contains(liked));
    expect(rows[at + 1], isA<StripRow>());
    expect((rows[at + 1] as StripRow).strip.items, hasLength(3));

    await feed.dislike(liked, leave: Duration.zero);
    await tester.pump(const Duration(milliseconds: 10));
    expect(feed.entries.contains(liked), isFalse);
    expect(source.votes[liked.item.book.id], 'down');
    expect(feed.strips.containsKey(liked.item.book.id), isFalse);
    // Lets the toasts and the taste refresh run out.
    await tester.pump(const Duration(seconds: 6));
  });
}

/// The store with its source given, and no server behind it.
class TestFeed extends FeedStore {
  TestFeed(this.source) : super(Session());
  final FeedSource source;

  @override
  FeedSource? get testSource => source;
}
