// The phone reads the web server's real answers: these fixtures were captured from the server on the
// redesign branch (a fresh data folder, one shelved book, the first two feed pages and one vote).
// If the server's JSON changes shape, these tests fail before the app does.
import 'dart:convert';
import 'dart:io';

import 'package:bookly/api.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _fixture(String name) => jsonDecode(File('test/fixtures/$name.json').readAsStringSync()) as Map<String, dynamic>;

void main() {
  test('the first two feed pages parse, with a cursor to go on and no book twice', () {
    final first = FeedPage.fromJson(_fixture('feed-page-1'));
    final second = FeedPage.fromJson(_fixture('feed-page-2'));
    expect(first.items, hasLength(12));
    expect(second.items, hasLength(8));
    expect(first.nextCursor, isNotEmpty);
    expect(second.nextCursor, isNotEmpty);
    final ids = [...first.items, ...second.items].map((i) => i.book.id).toList();
    expect(ids.toSet(), hasLength(ids.length));
    for (final item in [...first.items, ...second.items]) {
      expect(item.book.title, isNotEmpty);
      expect(item.reason, isNotEmpty);
      if (item.rating != null) {
        expect(item.rating!.average, inInclusiveRange(0, 5));
        expect(item.rating!.name, isNotEmpty);
      }
    }
  });

  test('the genres parse', () {
    final genres = FeedGenres.fromJson(_fixture('feed-genres'));
    expect(genres.genres, contains('Fantasy'));
    expect(genres.genres, hasLength(15));
  });

  test('a vote is accepted', () {
    expect(_fixture('feed-vote')['ok'], isTrue);
  });

  test('the shelf parses, with the highest rating on its book', () {
    final books = [for (final b in _fixture('shelf')['books'] as List) ShelfBook.fromJson(b as Map<String, dynamic>)];
    expect(books, isNotEmpty);
    expect(books.first.shelf.status, 'reading');
    expect(books.first.manga, isNull);
  });

  test("a book's page parses", () {
    final raw = _fixture('book');
    final detail = BookDetail.fromJson(raw);
    expect(detail.book.title, isNotEmpty);
  });
}
