import 'dart:math' as math;

import 'api.dart';
import 'stores.dart' show FeedSource;

/// A made-up endless feed for checking the feed's look before the server has `/api/v1/feed`.
/// Only in a debug build started with `--dart-define=FAKE_FEED=true`; never in a release.
const fakeFeed = bool.fromEnvironment('FAKE_FEED');

class FakeFeed implements FeedSource {
  static const _books = [
    ('The Name of the Wind', 'Patrick Rothfuss', '9780756404741', 'Fantasy', 4.52, 1240),
    ('Mistborn', 'Brandon Sanderson', '9780765311788', 'Fantasy', 4.47, 980),
    ('Circe', 'Madeline Miller', '9780316556347', 'Mythology', 4.27, 612),
    ('Dune', 'Frank Herbert', '9780441013593', 'Science fiction', 4.25, 3104),
    ('Project Hail Mary', 'Andy Weir', '9780593135204', 'Science fiction', 4.52, 811),
    ('The Silent Patient', 'Alex Michaelides', '9781250301697', 'Thriller', 4.08, 402),
    ('Gone Girl', 'Gillian Flynn', '9780307588371', 'Mystery', 3.8, 81),
    ('Sapiens', 'Yuval Noah Harari', '9780062316097', 'Philosophy', 4.39, 2210),
    ('Atomic Habits', 'James Clear', '9780735211292', 'Self-help', 4.38, 1503),
    ('Educated', 'Tara Westover', '9780399590504', 'Biography', 4.47, 690),
    ('The Hobbit', 'J. R. R. Tolkien', '9780547928227', 'Fantasy', 4.28, 5120),
    ('Pride and Prejudice', 'Jane Austen', '9780141439518', 'Classics', 4.29, 4410),
    ('Nineteen Eighty-Four', 'George Orwell', '9780451524935', 'Classics', 4.2, 6012),
    ('The Great Gatsby', 'F. Scott Fitzgerald', '9780743273565', 'Classics', 3.93, 4980),
    ('The Martian', 'Andy Weir', '9780553418026', 'Science fiction', 4.41, 1022),
    ('The Alchemist', 'Paulo Coelho', '9780062315007', 'Spirituality', 3.84, 507),
    ('Thinking, Fast and Slow', 'Daniel Kahneman', '9780374533557', 'Psychology', 4.18, 870),
    ('The Shining', 'Stephen King', '9780307743657', 'Horror', 4.25, 2004),
    ('The Book Thief', 'Markus Zusak', '9780375842207', 'Historical fiction', 4.38, 2640),
    ('The Hunger Games', 'Suzanne Collins', '9780439023528', 'Young adult', 4.33, 8811),
  ];

  static const _genres = [
    'Fantasy',
    'Science fiction',
    'Mystery',
    'Thriller',
    'Romance',
    'Horror',
    'Classics',
    'Self-help',
    'Philosophy',
    'Biography',
    'Psychology',
    'Spirituality',
    'Historical fiction',
    'Young adult',
    'Mythology',
  ];

  final Map<String, String> _votes = {};

  @override
  Future<FeedGenres> genres() async {
    final liked = <String>[
      for (final b in _books)
        if (_votes['fake-${b.$3}'] == 'up') b.$4,
    ];
    return FeedGenres(_genres, liked.toSet().take(3).toList());
  }

  @override
  Future<FeedPage> page({required String genre, String? cursor, required int limit}) async {
    await Future<void>.delayed(const Duration(milliseconds: 650));
    final at = int.tryParse(cursor ?? '') ?? 0;
    final round = at ~/ _books.length;
    final items = <FeedItem>[];
    for (var i = at; i < at + limit; i++) {
      final b = _books[i % _books.length];
      final id = round == 0 ? 'fake-${b.$3}' : 'fake-${b.$3}-$round';
      if (_votes[id] == 'down') continue;
      items.add(
        FeedItem(
          book: Book.fromJson({
            'id': id,
            'title': b.$1,
            'authors': [b.$2],
            'coverUrl': 'https://covers.openlibrary.org/b/isbn/${b.$3}-M.jpg',
            'categories': [b.$4],
          }),
          reason: i % 3 == 0 ? 'Because you’re reading The Alchemist' : 'Popular in ${b.$4}',
          rating: BestRating(average: b.$5, count: b.$6 ~/ math.max(1, round + 1), source: 'openlibrary', name: 'Open Library'),
          vote: _votes[id],
        ),
      );
    }
    final crossing = (at + limit) ~/ _books.length > round && at > 0;
    return FeedPage(items, '${at + limit}', crossing ? 'Worth a second look' : null);
  }

  @override
  Future<void> vote(String bookId, String? vote) async {
    if (vote == null) {
      _votes.remove(bookId);
    } else {
      _votes[bookId] = vote;
    }
  }
}
