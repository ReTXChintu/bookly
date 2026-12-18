import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../main.dart';
import '../player.dart';
import '../stores.dart';
import '../widgets.dart';
import 'home_screen.dart';
import 'library_screen.dart';
import 'me_screen.dart';
import 'player_screen.dart';
import 'search_screen.dart';

const _tabBarHeight = 64.0;
const _miniHeight = 60.0;

/// Opens the full-screen player, sliding up over everything.
void openPlayer(BuildContext context) {
  Navigator.of(context, rootNavigator: true).push(slideUpRoute(context, const PlayerScreen()));
}

/// The signed-in app: four tabs, each with its own stack of screens, the mini-player and the tab bar.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _tab = 0;
  final _navigators = List.generate(4, (_) => GlobalKey<NavigatorState>());
  final _heroes = List.generate(4, (_) => MaterialApp.createMaterialHeroController());
  ShelfStore? _shelf;
  FeedStore? _feed;
  final _manga = MangaShelf();

  /// Bumped when Home is tapped while on Home: the home screen scrolls back to the top.
  final homeTop = ValueNotifier<int>(0);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_shelf != null) return;
    final session = AppScope.of(context).session;
    _shelf = ShelfStore(session)..load();
    // Manga volumes on the shelves join the phone's own list, so one uploaded on the web shows on Home.
    _shelf!.addListener(() {
      final books = _shelf?.books;
      if (books != null) _manga.mergeServer(books);
    });
    _feed = FeedStore(session)..start();
    _manga.load();
  }

  @override
  void dispose() {
    _shelf?.dispose();
    _feed?.dispose();
    _manga.dispose();
    homeTop.dispose();
    toastLift.value = 16;
    super.dispose();
  }

  void _go(int tab) {
    if (tab == _tab) {
      // Tapping the open tab again goes back to its first screen.
      final nav = _navigators[tab].currentState;
      if (nav != null && nav.canPop()) {
        nav.popUntil((route) => route.isFirst);
      } else if (tab == 0) {
        homeTop.value++;
      }
      return;
    }
    HapticFeedback.selectionClick();
    setState(() => _tab = tab);
  }

  void _back() {
    final nav = _navigators[_tab].currentState;
    if (nav != null && nav.canPop()) {
      nav.pop();
    } else if (_tab != 0) {
      setState(() => _tab = 0);
    } else {
      SystemNavigator.pop();
    }
  }

  Widget _tabNavigator(int index, Widget root) => HeroControllerScope(
    controller: _heroes[index],
    child: Navigator(
      key: _navigators[index],
      onGenerateRoute: (settings) => PageRouteBuilder(settings: settings, pageBuilder: (_, _, _) => root, transitionDuration: Duration.zero),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final player = AppScope.of(context).player;
    final media = MediaQuery.of(context);
    return Stores(
      shelf: _shelf!,
      feed: _feed!,
      manga: _manga,
      goTab: _go,
      child: PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) _back();
        },
        child: Scaffold(
          backgroundColor: Dn.ink0,
          resizeToAvoidBottomInset: false,
          body: ListenableBuilder(
            listenable: player,
            builder: (context, _) {
              final mini = player.book != null;
              final inset = _tabBarHeight + media.padding.bottom + (mini ? _miniHeight + 8 : 0) + 8;
              WidgetsBinding.instance.addPostFrameCallback((_) => toastLift.value = _tabBarHeight + 8 + (mini ? _miniHeight + 8 : 0));
              return Stack(
                children: [
                  Positioned.fill(
                    child: MediaQuery(
                      data: media.copyWith(
                        padding: media.padding.copyWith(bottom: inset),
                        viewPadding: media.viewPadding.copyWith(bottom: inset),
                      ),
                      child: IndexedStack(
                        index: _tab,
                        children: [
                          _tabNavigator(0, HomeScreen(scrollToTop: homeTop)),
                          _tabNavigator(1, const SearchScreen()),
                          _tabNavigator(2, const LibraryScreen()),
                          _tabNavigator(3, const MeScreen()),
                        ],
                      ),
                    ),
                  ),
                  Positioned(
                    left: 8,
                    right: 8,
                    bottom: _tabBarHeight + media.padding.bottom + 8,
                    child: AnimatedSwitcher(
                      duration: motion(context, 420),
                      switchInCurve: easeOut,
                      transitionBuilder: (child, animation) => FadeTransition(
                        opacity: animation,
                        child: SlideTransition(
                          position: Tween(begin: const Offset(0, 0.45), end: Offset.zero).animate(animation),
                          child: child,
                        ),
                      ),
                      child: mini ? MiniPlayer(player: player, key: const ValueKey('mini')) : const SizedBox.shrink(),
                    ),
                  ),
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 0,
                    child: _TabBar(selected: _tab, onSelected: _go),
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

class _TabBar extends StatelessWidget {
  const _TabBar({required this.selected, required this.onSelected});
  final int selected;
  final ValueChanged<int> onSelected;

  static const _items = [(BkIcons.home, 'Home'), (BkIcons.search, 'Search'), (BkIcons.library, 'Library'), (BkIcons.me, 'Me')];

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.paddingOf(context).bottom;
    return ClipRect(
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 16, sigmaY: 16),
        child: Container(
          height: _tabBarHeight + bottom,
          padding: EdgeInsets.only(bottom: bottom),
          decoration: const BoxDecoration(
            color: Color(0xF00B0C16),
            border: Border(top: BorderSide(color: Dn.line)),
          ),
          child: Semantics(
            container: true,
            label: 'Main',
            child: LayoutBuilder(
              builder: (context, box) {
                final width = box.maxWidth / _items.length;
                return Stack(
                  children: [
                    // The gold mark slides to the chosen tab with a little overshoot.
                    AnimatedPositioned(
                      duration: motion(context, 450),
                      curve: const Cubic(0.3, 1.25, 0.5, 1),
                      left: width * selected,
                      top: 0,
                      width: width,
                      height: _tabBarHeight,
                      child: IgnorePointer(
                        child: Stack(
                          alignment: Alignment.topCenter,
                          children: [
                            Container(
                              width: 28,
                              height: 3,
                              decoration: const BoxDecoration(
                                color: Dn.gold,
                                borderRadius: BorderRadius.vertical(bottom: Radius.circular(3)),
                                boxShadow: [BoxShadow(color: Color(0xCCF5B544), blurRadius: 14)],
                              ),
                            ),
                            Positioned(
                              top: 8,
                              child: Container(
                                width: 58,
                                height: 30,
                                decoration: BoxDecoration(color: Dn.goldSoft, borderRadius: BorderRadius.circular(999)),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    Row(
                      children: [
                        for (final (i, (icon, label)) in _items.indexed)
                          Expanded(
                            child: Semantics(
                              selected: i == selected,
                              child: Press(
                                onTap: () => onSelected(i),
                                label: label,
                                excludeChildSemantics: true,
                                radius: 16,
                                child: SizedBox(
                                  height: _tabBarHeight,
                                  child: Column(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      TweenAnimationBuilder<Color?>(
                                        tween: ColorTween(end: i == selected ? Dn.gold : Dn.text3),
                                        duration: motion(context, 250),
                                        builder: (context, color, _) => Column(
                                          children: [
                                            BkIcon(icon, size: 22, color: color),
                                            const SizedBox(height: 3),
                                            Text(
                                              label,
                                              style: sans(11, weight: FontWeight.w700, color: color),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

/// The book playing, over the tab bar: tap it for the player, or play and pause from here.
class MiniPlayer extends StatelessWidget {
  const MiniPlayer({super.key, required this.player});
  final BookPlayer player;

  @override
  Widget build(BuildContext context) {
    final book = player.book!;
    final track = player.currentTrack;
    final playing = player.isPlaying;
    return Container(
      height: _miniHeight,
      decoration: BoxDecoration(
        color: Dn.ink2,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Dn.line2),
        boxShadow: const [BoxShadow(color: Color(0xCC000000), blurRadius: 40, spreadRadius: -12, offset: Offset(0, 18))],
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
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
                    child: const ColoredBox(color: Dn.violet),
                  ),
                );
              },
            ),
          ),
          Row(
            children: [
              Expanded(
                child: Press(
                  onTap: () => openPlayer(context),
                  label: 'Open the player: ${book.title}${track == null ? '' : ', ${track.title}'}',
                  excludeChildSemantics: true,
                  radius: 16,
                  scale: 0.98,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(10, 8, 6, 8),
                    child: Row(
                      children: [
                        BookCover.of(book, width: 30, radius: 5, shadow: false),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                track?.title ?? book.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: sans(13, weight: FontWeight.w700, color: Dn.text),
                              ),
                              const SizedBox(height: 2),
                              Row(
                                children: [
                                  if (playing) ...[const EqBars(height: 10), const SizedBox(width: 6)],
                                  Flexible(
                                    child: Text(
                                      [book.title, ?player.voiceName].join(' · '),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: sans(12, weight: FontWeight.w600, color: Dn.violet),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              RoundButton(playing ? BkIcons.pause : BkIcons.play, label: playing ? 'Pause' : 'Play', color: Dn.text, iconSize: 24, onTap: player.toggle),
              const SizedBox(width: 6),
            ],
          ),
        ],
      ),
    );
  }
}
