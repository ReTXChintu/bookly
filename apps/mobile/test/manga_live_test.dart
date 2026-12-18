// Runs the manga reader against a real Bookly server whose book BOOKLY_TEST_MANGA_BOOK has a volume:
//   BOOKLY_TEST_URL=http://localhost:3104 BOOKLY_TEST_PASSWORD=... BOOKLY_TEST_MANGA_BOOK=<id> flutter test test/manga_live_test.dart
// BOOKLY_SHOTS=<folder> also saves pictures of the screen there. Skipped when the server is not given.
import 'dart:io';
import 'dart:ui' as ui;

import 'package:bookly/api.dart';
import 'package:bookly/screens/manga_screen.dart';
import 'package:bookly/theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  // The reader loads its pages from the server for real.
  HttpOverrides.global = null;
  final url = Platform.environment['BOOKLY_TEST_URL'];
  final password = Platform.environment['BOOKLY_TEST_PASSWORD'];
  final bookId = Platform.environment['BOOKLY_TEST_MANGA_BOOK'];
  final shots = Platform.environment['BOOKLY_SHOTS'];
  final skip = url == null || password == null || bookId == null ? 'set BOOKLY_TEST_URL, BOOKLY_TEST_PASSWORD and BOOKLY_TEST_MANGA_BOOK' : null;

  Future<void> loadFonts() async {
    for (final (family, files) in [
      ('Fraunces', ['Variable']),
      ('Manrope', ['Variable']),
      ('Literata', ['Regular', 'Medium', 'SemiBold']),
    ]) {
      final loader = FontLoader(family);
      for (final file in files) {
        loader.addFont(rootBundle.load('assets/fonts/$family-$file.ttf'));
      }
      await loader.load();
    }
  }

  Future<void> shoot(WidgetTester tester, String name) async {
    if (shots == null) return;
    await tester.runAsync(() async {
      final boundary = tester.renderObject<RenderRepaintBoundary>(find.byKey(const ValueKey('screen')));
      final image = await boundary.toImage(pixelRatio: 2);
      final png = await image.toByteData(format: ui.ImageByteFormat.png);
      await File('$shots/$name.png').writeAsBytes(png!.buffer.asUint8List());
    });
  }

  /// Lets the real network and image decoding run, then draws the result.
  Future<void> settle(WidgetTester tester, [int rounds = 20]) async {
    // Each step of a load (connect, reply, decode) runs on the real event loop, and its result is handled at the next frame.
    for (var i = 0; i < rounds; i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
      await tester.pump(const Duration(milliseconds: 20));
    }
  }

  /// Half a second of frames; pumpAndSettle never settles while a page's spinner turns.
  Future<void> frames(WidgetTester tester) async {
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
  }

  /// The pages the page view has on screen, by their pictures' labels.
  List<String?> shown(WidgetTester tester) => tester
      .widgetList<Image>(find.byType(Image))
      .where((image) => tester.getRect(find.byWidget(image)).overlaps(tester.getRect(find.byType(PageView))))
      .map((image) => image.semanticLabel)
      .toList();

  /// The page the bottom bar shows, from its "6 / 212".
  int pageShown(WidgetTester tester) {
    final label = tester
        .widgetList<Text>(find.byType(Text))
        .map((t) => t.textSpan?.toPlainText() ?? t.data ?? '')
        .firstWhere((t) => RegExp(r'^\d+ / \d+$').hasMatch(t));
    return int.parse(label.split(' / ').first);
  }

  testWidgets(
    'reads a volume right to left, turns by tap and slider, saves the page',
    (tester) async {
      SharedPreferences.setMockInitialValues({});
      await tester.runAsync(loadFonts);
      final api = (await tester.runAsync(() async => Api(url!, await Api.login(url, password!))))!;
      // Start on page 5, right to left.
      await tester.runAsync(() => api.saveMangaPage(bookId!, 5, rightToLeft: true));
      final detail = (await tester.runAsync(() => api.book(bookId!)))!;
      expect(detail.manga, isNotNull);
      expect(detail.manga!.page, 5);
      expect(detail.manga!.rightToLeft, isTrue);

      tester.view.physicalSize = const Size(390 * 3, 844 * 3);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        RepaintBoundary(
          key: const ValueKey('screen'),
          child: MaterialApp(
            theme: buildTheme(),
            home: MangaScreen(api: api, book: detail.book, volume: detail.manga!),
          ),
        ),
      );
      await settle(tester, 30);
      expect(pageShown(tester), 5);
      await shoot(tester, 'phone-reader-rtl');

      // Right to left: a tap on the left third goes on, on the right third goes back.
      await tester.tapAt(const Offset(40, 420));
      await frames(tester);
      expect(pageShown(tester), 6);
      await tester.tapAt(const Offset(350, 420));
      await frames(tester);
      expect(pageShown(tester), 5);

      // A swipe to the right goes on in a manga.
      await tester.fling(find.byType(PageView), const Offset(300, 0), 1500);
      await frames(tester);
      await frames(tester);
      expect(pageShown(tester), 6);
      await settle(tester);
      await shoot(tester, 'phone-reader-double-page');

      // The middle hides the bars, and brings them back.
      await tester.tapAt(const Offset(195, 420));
      await frames(tester);
      expect(find.byType(Slider), findsNothing);
      expect(shown(tester), ['Page 6 of ${detail.manga!.pages}'], reason: 'hiding the bars keeps the page');
      await shoot(tester, 'phone-reader-no-bars');
      await tester.tapAt(const Offset(195, 420));
      await frames(tester);
      expect(find.byType(Slider), findsOneWidget);

      // Pinch to zoom: two fingers moving apart.
      final centre = tester.getCenter(find.byType(PageView));
      final one = await tester.startGesture(centre - const Offset(30, 0));
      final two = await tester.startGesture(centre + const Offset(30, 0));
      for (var i = 1; i <= 10; i++) {
        await one.moveTo(centre - Offset(30.0 + i * 8, 0));
        await two.moveTo(centre + Offset(30.0 + i * 8, 0));
        await tester.pump(const Duration(milliseconds: 16));
      }
      await one.up();
      await two.up();
      await frames(tester);
      final zoomed = tester.widget<InteractiveViewer>(find.byType(InteractiveViewer).first).transformationController!.value.getMaxScaleOnAxis();
      expect(zoomed, greaterThan(1.5));
      expect(shown(tester), ['Page 6 of ${detail.manga!.pages}'], reason: 'zooming keeps the page');
      await settle(tester);
      await shoot(tester, 'phone-reader-zoomed');
      // Zoomed in, a sideways drag looks around the page rather than turning it.
      await tester.dragFrom(centre, const Offset(120, 0));
      await frames(tester);
      expect(pageShown(tester), 6);

      // The slider jumps (it runs right to left too: its far left is the last page).
      final slider = tester.getRect(find.byType(Slider));
      await tester.dragFrom(slider.center, Offset(-slider.width, 0));
      await frames(tester);
      expect(pageShown(tester), detail.manga!.pages);

      // Left to right from the direction pill in the top bar.
      await settle(tester);
      await tester.tap(find.text('Right to left'));
      await frames(tester);
      expect(find.text('Left to right'), findsOneWidget);
      await tester.tapAt(const Offset(40, 420)); // the left now goes back
      await frames(tester);
      expect(pageShown(tester), detail.manga!.pages - 1);
      await settle(tester);
      await shoot(tester, 'phone-reader-ltr');

      // The page and direction reach the server (saved a second after turning).
      await tester.pump(const Duration(milliseconds: 1100)); // the save timer
      // The request runs on the real network; its replies are handled between frames.
      for (var i = 0; i < 15; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 150)));
        await tester.pump();
      }
      final after = (await tester.runAsync(() => api.book(bookId!)))!;
      expect(after.manga!.page, detail.manga!.pages - 1);
      expect(after.manga!.rightToLeft, isFalse);
      expect(after.shelf!.progress, closeTo((detail.manga!.pages - 1) / detail.manga!.pages, 0.01));

      // Put it back to right to left for the next run.
      await tester.runAsync(() => api.saveMangaPage(bookId!, 5, rightToLeft: true));
      await tester.pumpWidget(const SizedBox());
      // Lets the request timeouts started on the way run out.
      await tester.pump(const Duration(seconds: 30));
    },
    skip: skip != null,
    timeout: const Timeout(Duration(minutes: 3)),
  );
}
