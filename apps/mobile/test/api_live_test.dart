// Runs the app's API client against a real Bookly server:
//   BOOKLY_TEST_URL=http://localhost:3001 BOOKLY_TEST_PASSWORD=... flutter test
// Skipped when those are not set.
import 'dart:io';

import 'package:bookly/api.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final url = Platform.environment['BOOKLY_TEST_URL'];
  final password = Platform.environment['BOOKLY_TEST_PASSWORD'];
  final skip = url == null || password == null ? 'set BOOKLY_TEST_URL and BOOKLY_TEST_PASSWORD' : null;

  test('normaliseServer', () {
    expect(normaliseServer(' 192.168.1.5:3000/ '), 'http://192.168.1.5:3000');
    expect(normaliseServer('https://books.example.com'), 'https://books.example.com');
  });

  test('wrong password is refused with a readable message', () async {
    expect(() => Api.login(url!, 'definitely-wrong'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)));
  }, skip: skip);

  test('unreachable server gives a readable message', () async {
    expect(() => Api.login('http://127.0.0.1:9', 'x'), throwsA(isA<ApiException>()));
  });

  test(
    'shelf, search, book, shelf changes and listening position',
    () async {
      final api = Api(url!, await Api.login(url, password!));

      final found = await api.search('the alchemist coelho');
      expect(found.books, isNotEmpty);
      final alchemist = found.books.firstWhere((b) => b.title == 'The Alchemist');
      expect(alchemist.authors, contains('Paulo Coelho'));

      var detail = await api.book(alchemist.id);
      expect(detail.book.title, 'The Alchemist');
      expect(detail.book.ratings, isNotEmpty);
      expect(detail.tracks, isNotEmpty, reason: 'the test server has narrated tracks for this book');
      expect(detail.audio.tracksTotal, greaterThanOrEqualTo(detail.tracks.length));

      detail = await api.updateShelf(alchemist.id, {'status': 'reading', 'rating': 5, 'notes': 'from the phone', 'progress': 0.25});
      expect(detail.shelf!.status, 'reading');
      expect(detail.shelf!.myRating, 5);
      expect(detail.shelf!.notes, 'from the phone');
      expect(detail.shelf!.progress, closeTo(0.25, 0.001));

      await api.saveListening(alchemist.id, detail.tracks.first.index, 12.5);
      detail = await api.book(alchemist.id);
      expect(detail.start!.track, detail.tracks.first.index);
      expect(detail.start!.position, closeTo(12.5, 0.01));

      final shelf = await api.shelf();
      final onShelf = shelf.firstWhere((b) => b.book.id == alchemist.id);
      expect(onShelf.hasAudio, isTrue);

      // The audio URL the player will use must stream with only the token in the URL.
      final request = await HttpClient().getUrl(api.audioUri(alchemist.id, detail.tracks.first.index));
      final response = await request.close();
      expect(response.statusCode, 200);
      expect(response.headers.contentType.toString(), contains('audio/mp4'));
      await response.drain<void>();

      expect(() => Api(url, 'bad.token').shelf(), throwsA(isA<ApiException>().having((e) => e.signedOut, 'signedOut', isTrue)));
    },
    skip: skip,
    timeout: const Timeout(Duration(minutes: 2)),
  );
}
