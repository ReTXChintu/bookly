import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:just_audio_background/just_audio_background.dart';

import 'downloads.dart';
import 'player.dart';
import 'screens/login_screen.dart';
import 'screens/shell.dart';
import 'session.dart';
import 'theme.dart';
import 'widgets.dart' show ToastHost;

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Keeps audio playing with the screen off and puts controls on the lock screen.
  await JustAudioBackground.init(
    androidNotificationChannelId: 'com.bookly.bookly.audio',
    androidNotificationChannelName: 'Audiobook playback',
    androidNotificationOngoing: true,
  );
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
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
      // Desert Night is dark only.
      theme: buildTheme(),
      themeMode: ThemeMode.dark,
      builder: (context, child) => AnnotatedRegion<SystemUiOverlayStyle>(
        value: Dn.systemBars,
        child: Stack(children: [child!, const ToastHost()]),
      ),
      home: ListenableBuilder(
        listenable: session,
        builder: (context, _) => AnimatedSwitcher(
          duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 420),
          child: session.signedIn ? const HomeShell(key: ValueKey('shell')) : const LoginScreen(key: ValueKey('login')),
        ),
      ),
    );
  }
}
