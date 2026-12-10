import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:just_audio_background/just_audio_background.dart';

import 'downloads.dart';
import 'player.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';
import 'session.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Keeps audio playing with the screen off and puts controls on the lock screen.
  await JustAudioBackground.init(
    androidNotificationChannelId: 'com.bookly.bookly.audio',
    androidNotificationChannelName: 'Audiobook playback',
    androidNotificationOngoing: true,
  );
  final session = Session();
  final downloads = Downloads();
  await Future.wait([session.load(), downloads.load()]);
  runApp(AppScope(session: session, downloads: downloads, player: BookPlayer(downloads), child: const BooklyApp()));
}

/// Hands the app-wide objects to every screen.
class AppScope extends InheritedWidget {
  const AppScope({super.key, required this.session, required this.downloads, required this.player, required super.child});

  final Session session;
  final Downloads downloads;
  final BookPlayer player;

  static AppScope of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!;

  @override
  bool updateShouldNotify(AppScope oldWidget) => false;
}

class BooklyApp extends StatelessWidget {
  const BooklyApp({super.key});

  @override
  Widget build(BuildContext context) {
    final session = AppScope.of(context).session;
    return MaterialApp(
      title: 'Bookly',
      debugShowCheckedModeBanner: false,
      // Dark is the look on the phone; a phone set to light gets the light palette.
      theme: buildTheme(Brightness.light),
      darkTheme: buildTheme(Brightness.dark),
      builder: (context, child) => AnnotatedRegion<SystemUiOverlayStyle>(value: Bk.of(context).systemBars(), child: child!),
      home: ListenableBuilder(listenable: session, builder: (context, _) => session.signedIn ? const HomeScreen() : const LoginScreen()),
    );
  }
}
