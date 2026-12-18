import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api.dart';
import '../widgets.dart';
import 'player_screen.dart' show ReadingPalette;

/// The manga and comics reader: one page at a time, swiped sideways, right to left for manga.
/// Pinch to zoom; tap the left or right third to turn, the middle to show or hide the bars.
class MangaScreen extends StatefulWidget {
  const MangaScreen({super.key, required this.api, required this.book, required this.volume});
  final Api api;
  final Book book;
  final MangaVolume volume;

  @override
  State<MangaScreen> createState() => _MangaScreenState();
}

class _MangaScreenState extends State<MangaScreen> with WidgetsBindingObserver {
  late final PageController _pages;
  late int _index; // from 0
  late bool _rtl;
  ReadingPalette? _palette; // null until the saved choice is read: the system's brightness until then
  bool _bars = true;

  /// The page being looked at is zoomed in: sideways drags pan it instead of turning.
  bool _zoomed = false;
  final _zoom = <int, TransformationController>{};

  /// What the server last heard, so an unchanged place is not sent again.
  late int _savedPage;
  late bool _savedRtl;
  Timer? _saveTimer;
  int? _cacheBytesBefore;

  int get _count => widget.volume.pages;

  @override
  void initState() {
    super.initState();
    _index = (widget.volume.page - 1).clamp(0, _count - 1);
    _rtl = widget.volume.rightToLeft;
    _savedPage = widget.volume.page;
    _savedRtl = _rtl;
    _pages = PageController(initialPage: _index);
    WidgetsBinding.instance.addObserver(this);
    // Pages are big pictures: keep more of them decoded, so going back a few pages is instant.
    final cache = PaintingBinding.instance.imageCache;
    _cacheBytesBefore = cache.maximumSizeBytes;
    cache.maximumSizeBytes = math.max(cache.maximumSizeBytes, 300 << 20);
    unawaited(_loadPrefs());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _precacheAround(_index);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _saveTimer?.cancel();
    unawaited(_save());
    _pages.dispose();
    for (final controller in _zoom.values) {
      controller.dispose();
    }
    if (_cacheBytesBefore != null) PaintingBinding.instance.imageCache.maximumSizeBytes = _cacheBytesBefore!;
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) unawaited(_save());
  }

  Future<void> _loadPrefs() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    // The same page colour as the read-along player.
    final name = prefs.getString('reader:page');
    setState(() => _palette = ReadingPalette.all.where((p) => p.name == name).firstOrNull);
  }

  ReadingPalette get _colors => _palette ?? (MediaQuery.platformBrightnessOf(context) == Brightness.dark ? ReadingPalette.dark : ReadingPalette.light);

  // --- pages --------------------------------------------------------------------------

  ImageProvider _image(int index) {
    final screen = MediaQuery.sizeOf(context);
    final ratio = MediaQuery.devicePixelRatioOf(context);
    // Decoded a little larger than the screen, so a zoomed page stays sharp without holding the full picture.
    final width = (math.min(screen.width, screen.height) * ratio * 1.6).round();
    return ResizeImage.resizeIfNeeded(width, null, NetworkImage(widget.api.mangaPageUri(widget.book.id, index + 1, version: widget.volume.version).toString()));
  }

  void _precacheAround(int index) {
    for (final i in [index + 1, index + 2, index - 1]) {
      if (i >= 0 && i < _count) unawaited(precacheImage(_image(i), context, onError: (_, _) {}));
    }
  }

  TransformationController _zoomFor(int index) => _zoom.putIfAbsent(index, () {
    final controller = TransformationController();
    controller.addListener(() {
      if (index != _index) return;
      final zoomed = controller.value.getMaxScaleOnAxis() > 1.01;
      if (zoomed == _zoomed) return;
      setState(() => _zoomed = zoomed);
      // A pinch that starts while a page is still sliding in would leave it half on screen, and stuck.
      final at = _pages.hasClients ? _pages.page : null;
      if (zoomed && at != null && (at - _index).abs() > 0.001) _pages.jumpToPage(_index);
    });
    return controller;
  });

  void _onPageChanged(int index) {
    // The page left behind goes back to fitting the screen.
    _zoom[_index]?.value = Matrix4.identity();
    setState(() {
      _index = index;
      _zoomed = false;
    });
    _precacheAround(index);
    _saveTimer?.cancel();
    _saveTimer = Timer(const Duration(seconds: 1), _save);
  }

  void _goTo(int index, {bool animate = true}) {
    final target = index.clamp(0, _count - 1);
    if (target == _index) return;
    if (animate && (target - _index).abs() == 1) {
      unawaited(_pages.animateToPage(target, duration: const Duration(milliseconds: 220), curve: Curves.easeOut));
    } else {
      _pages.jumpToPage(target);
    }
  }

  /// A tap on the left or right of the page turns that way; in a manga the next page is on the left.
  void _onTapUp(TapUpDetails details) {
    final width = MediaQuery.sizeOf(context).width;
    final x = details.globalPosition.dx;
    if (x < width / 3) {
      _goTo(_rtl ? _index + 1 : _index - 1);
    } else if (x > width * 2 / 3) {
      _goTo(_rtl ? _index - 1 : _index + 1);
    } else {
      setState(() => _bars = !_bars);
    }
  }

  Future<void> _save() async {
    final page = _index + 1;
    if (page == _savedPage && _rtl == _savedRtl) return;
    _savedPage = page;
    _savedRtl = _rtl;
    try {
      await widget.api.saveMangaPage(widget.book.id, page, rightToLeft: _rtl);
    } catch (_) {
      // Offline: the next page turn tries again.
      _savedPage = -1;
    }
  }

  void _setDirection(bool rtl) {
    if (rtl == _rtl) return;
    setState(() => _rtl = rtl);
    unawaited(_save());
  }

  Future<void> _setPalette(ReadingPalette palette) async {
    setState(() => _palette = palette);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('reader:page', palette.name);
  }

  // --- the screen -------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final c = _colors;
    final dark = c.brightness == Brightness.dark;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: dark ? Brightness.light : Brightness.dark,
        statusBarBrightness: c.brightness,
        systemNavigationBarColor: _bars ? c.panel : c.bg,
        systemNavigationBarDividerColor: _bars ? c.panel : c.bg,
        systemNavigationBarIconBrightness: dark ? Brightness.light : Brightness.dark,
      ),
      child: Theme(
        data: buildTheme(c.brightness),
        child: Scaffold(
          backgroundColor: c.bg,
          body: Column(
            children: [
              // Top bar: back, the title, the reader's settings.
              AnimatedSize(
                duration: const Duration(milliseconds: 180),
                child: _bars
                    ? Container(
                        color: c.panel,
                        padding: EdgeInsets.fromLTRB(8, MediaQuery.paddingOf(context).top + 6, 8, 6),
                        child: Row(
                          children: [
                            RoundIconButton(BkIcons.back, color: c.ink, tooltip: 'Back to the book', onPressed: () => Navigator.of(context).maybePop()),
                            const SizedBox(width: 4),
                            Expanded(
                              child: Text(
                                widget.book.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: serif(19, weight: FontWeight.w500, color: c.strong, height: 1.2),
                              ),
                            ),
                            RoundIconButton(BkIcons.settings, color: c.ink, tooltip: 'Reader settings', onPressed: _openSettings),
                          ],
                        ),
                      )
                    : SizedBox(width: double.infinity, height: MediaQuery.paddingOf(context).top),
              ),
              // Always here (only flat when the bars are hidden), so the page view below keeps its place in
              // this column: moved, it would be built anew and jump back to the page the reader opened at.
              Container(height: _bars ? 1 : 0, color: c.line),

              // The pages
              Expanded(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTapUp: _onTapUp,
                  child: PageView.builder(
                    controller: _pages,
                    // Reversed for a manga: the first page is on the right and a swipe to the right goes on.
                    reverse: _rtl,
                    physics: _zoomed ? const NeverScrollableScrollPhysics() : const PageScrollPhysics(),
                    itemCount: _count,
                    onPageChanged: _onPageChanged,
                    itemBuilder: (context, index) => _page(index, c),
                  ),
                ),
              ),

              // Bottom bar: the slider and where the reader is.
              Container(height: _bars ? 1 : 0, color: c.line),
              AnimatedSize(
                duration: const Duration(milliseconds: 180),
                child: _bars ? _bottomBar(c) : SizedBox(width: double.infinity, height: MediaQuery.paddingOf(context).bottom),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _page(int index, ReadingPalette c) {
    return InteractiveViewer(
      transformationController: _zoomFor(index),
      minScale: 1,
      maxScale: 4,
      // Pans only once zoomed in, so a sideways swipe at normal size turns the page.
      panEnabled: _zoomed,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
        child: Center(
          child: Image(
            image: _image(index),
            fit: BoxFit.contain,
            gaplessPlayback: true,
            semanticLabel: 'Page ${index + 1} of $_count',
            frameBuilder: (context, child, frame, sync) => sync || frame != null
                ? child
                : Center(
                    child: SizedBox(width: 28, height: 28, child: CircularProgressIndicator(strokeWidth: 2.5, color: c.accent)),
                  ),
            errorBuilder: (context, error, stack) => Padding(
              padding: const EdgeInsets.all(24),
              child: Text(
                'Page ${index + 1} could not be loaded. Check the connection and turn back to it.',
                textAlign: TextAlign.center,
                style: sans(14, color: c.muted, height: 1.45),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _bottomBar(ReadingPalette c) {
    final page = _index + 1;
    final percent = (page / _count * 100).round();
    return Container(
      color: c.panel,
      padding: EdgeInsets.fromLTRB(16, 4, 16, 10 + MediaQuery.paddingOf(context).bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          // A manga's slider runs right to left, like its pages.
          Directionality(
            textDirection: _rtl ? TextDirection.rtl : TextDirection.ltr,
            child: SliderTheme(
              data: SliderThemeData(
                trackHeight: 4,
                activeTrackColor: c.accent,
                inactiveTrackColor: c.panel2,
                thumbColor: c.accent,
                overlayColor: c.accent.withValues(alpha: 0.16),
                trackShape: const RoundedRectSliderTrackShape(),
                thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 7, elevation: 0, pressedElevation: 0),
                overlayShape: const RoundSliderOverlayShape(overlayRadius: 18),
              ),
              child: Slider(
                padding: const EdgeInsets.symmetric(vertical: 10),
                value: page.toDouble(),
                min: 1,
                max: math.max(2, _count).toDouble(),
                divisions: _count > 1 ? _count - 1 : null,
                semanticFormatterCallback: (v) => 'Page ${v.round()} of $_count',
                onChanged: _count > 1 ? (v) => _goTo(v.round() - 1, animate: false) : null,
              ),
            ),
          ),
          Row(
            children: [
              RoundIconButton(
                BkIcons.back,
                color: c.ink,
                tooltip: _rtl ? 'Next page' : 'Previous page',
                onPressed: () => _goTo(_rtl ? _index + 1 : _index - 1),
              ),
              Expanded(
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(text: 'Page $page of $_count', style: sans(14, weight: FontWeight.w600, color: c.ink, tabular: true)),
                      TextSpan(text: ' · $percent%', style: sans(14, color: c.muted, tabular: true)),
                    ],
                  ),
                  textAlign: TextAlign.center,
                ),
              ),
              RoundIconButton(
                BkIcons.forward,
                color: c.ink,
                tooltip: _rtl ? 'Previous page' : 'Next page',
                onPressed: () => _goTo(_rtl ? _index - 1 : _index + 1),
              ),
            ],
          ),
        ],
      ),
    );
  }

  void _openSettings() {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      barrierColor: const Color(0x8C0A0806),
      elevation: 0,
      isScrollControlled: true,
      builder: (sheetContext) => StatefulBuilder(
        builder: (sheetContext, refresh) {
          final c = _colors;
          Widget label(String text) => Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(text, style: sans(13, weight: FontWeight.w600, color: c.muted)),
          );
          return Container(
            decoration: BoxDecoration(
              color: c.panel,
              borderRadius: const BorderRadius.vertical(top: Radius.circular(22)),
              boxShadow: const [BoxShadow(color: Color(0x59000000), blurRadius: 40, offset: Offset(0, -12))],
            ),
            padding: EdgeInsets.fromLTRB(20, 10, 20, 20 + MediaQuery.paddingOf(sheetContext).bottom),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(color: c.line, borderRadius: BorderRadius.circular(2)),
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Semantics(
                        header: true,
                        child: Text('Reading', style: serif(22, weight: FontWeight.w500, color: c.strong, height: 1.25)),
                      ),
                    ),
                    RoundIconButton(BkIcons.x, color: c.ink, background: c.panel2, tooltip: 'Close', iconSize: 20, onPressed: () => Navigator.of(sheetContext).pop()),
                  ],
                ),
                const SizedBox(height: 18),
                label('Direction'),
                Segmented<bool>(
                  choices: const [(true, 'Right to left'), (false, 'Left to right')],
                  selected: _rtl,
                  onSelected: (rtl) {
                    _setDirection(rtl);
                    refresh(() {});
                  },
                  track: c.panel2,
                  ink: c.ink,
                  accent: c.accent,
                  onAccent: c.onAccent,
                ),
                const SizedBox(height: 8),
                Text('Manga reads right to left; most comics left to right.', style: sans(13, color: c.muted, height: 1.4)),
                const SizedBox(height: 18),
                label('Page'),
                Row(
                  children: [
                    for (final (i, p) in ReadingPalette.all.indexed) ...[
                      if (i > 0) const SizedBox(width: 10),
                      Expanded(
                        child: Semantics(
                          button: true,
                          selected: identical(p, c),
                          label: '${p.name} page',
                          excludeSemantics: true,
                          child: Material(
                            color: p.bg,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                              side: BorderSide(color: identical(p, c) ? c.accent : c.line, width: identical(p, c) ? 2 : 1),
                            ),
                            clipBehavior: Clip.antiAlias,
                            child: InkWell(
                              onTap: () async {
                                await _setPalette(p);
                                refresh(() {});
                              },
                              child: SizedBox(
                                height: 64,
                                child: Center(child: Text(p.name, style: sans(14, weight: FontWeight.w600, color: p.ink))),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 18),
                Text(
                  'Pinch to zoom, and drag to look around a zoomed page. Tap the middle of the page to hide these bars.',
                  style: sans(13, color: c.muted, height: 1.45),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
