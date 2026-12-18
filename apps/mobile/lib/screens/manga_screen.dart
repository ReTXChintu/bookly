import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../api.dart';
import '../palette.dart';
import '../stores.dart';
import '../widgets.dart';

/// The manga and comics reader: one page at a time, swiped sideways, right to left for manga, each page
/// turning in with a little depth. Pinch to zoom; tap the left or right third to turn, the middle to show or hide the bars.
class MangaScreen extends StatefulWidget {
  const MangaScreen({super.key, required this.api, required this.book, required this.volume, this.manga});
  final Api api;
  final Book book;
  final MangaVolume volume;

  /// Where the page reached is remembered on the phone, for Home and Library.
  final MangaShelf? manga;

  @override
  State<MangaScreen> createState() => _MangaScreenState();
}

class _MangaScreenState extends State<MangaScreen> with WidgetsBindingObserver {
  late final PageController _pages;
  late int _index; // from 0
  late bool _rtl;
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
    unawaited(_remember());
  }

  Future<void> _remember() async => widget.manga?.remember(widget.book, widget.volume, page: _index + 1, rightToLeft: _rtl);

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
    unawaited(_remember());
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

  // --- the screen -------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Scaffold(
      backgroundColor: Dn.ink0,
      body: Stack(
        children: [
          Positioned.fill(
            child: Center(
              child: SizedBox(
                width: 360,
                height: 460,
                child: CoverColor(
                  url: widget.book.coverUrl,
                  seed: widget.book.id,
                  builder: (context, color) => Glow(color: color, breathe: true),
                ),
              ),
            ),
          ),
          Column(
            children: [
              AnimatedSize(
                duration: motion(context, 220),
                curve: easeOut,
                child: _bars ? _topBar(top) : SizedBox(width: double.infinity, height: top),
              ),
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
                    itemBuilder: (context, index) => _turning(index, _page(index)),
                  ),
                ),
              ),
              AnimatedSize(
                duration: motion(context, 220),
                curve: easeOut,
                child: _bars ? _bottomBar(bottom) : SizedBox(width: double.infinity, height: bottom),
              ),
            ],
          ),
        ],
      ),
    );
  }

  /// A page sliding in turns a little in depth, like a page of a book, and fades.
  Widget _turning(int index, Widget page) {
    if (calm(context)) return page;
    return AnimatedBuilder(
      animation: _pages,
      child: page,
      builder: (context, child) {
        final at = _pages.hasClients && _pages.position.haveDimensions ? (_pages.page ?? _index.toDouble()) : _index.toDouble();
        final delta = (index - at).clamp(-1.0, 1.0);
        if (delta.abs() < 0.001) return child!;
        final turn = (_rtl ? -delta : delta) * 0.28;
        return Opacity(
          opacity: (1 - delta.abs() * 0.6).clamp(0.0, 1.0),
          child: Transform(
            alignment: delta > 0 == !_rtl ? Alignment.centerLeft : Alignment.centerRight,
            transform: Matrix4.identity()
              ..setEntry(3, 2, 0.0011)
              ..rotateY(turn),
            child: child,
          ),
        );
      },
    );
  }

  Widget _topBar(double top) => Container(
    padding: EdgeInsets.fromLTRB(8, top + 4, 8, 4),
    decoration: const BoxDecoration(
      color: Color(0xE60B0C16),
      border: Border(bottom: BorderSide(color: Dn.line)),
    ),
    child: Row(
      children: [
        RoundButton(BkIcons.back, label: 'Close reader', color: Dn.text, onTap: () => Navigator.of(context).maybePop()),
        const SizedBox(width: 4),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                widget.book.title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: display(17, color: Dn.text),
              ),
              if (widget.book.authors.isNotEmpty)
                Text(
                  widget.book.authorLine,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: sans(12, color: Dn.text3),
                ),
            ],
          ),
        ),
        Semantics(
          toggled: _rtl,
          child: Press(
            onTap: () {
              _setDirection(!_rtl);
              showToast(_rtl ? 'Right to left, like a manga' : 'Left to right, like a comic');
            },
            label: _rtl ? 'Reading right to left. Switch to left to right' : 'Reading left to right. Switch to right to left',
            excludeChildSemantics: true,
            radius: 999,
            child: SizedBox(
              height: 48,
              child: Center(
                child: AnimatedContainer(
                  duration: motion(context, 250),
                  height: 30,
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: Dn.goldSoft, borderRadius: BorderRadius.circular(999)),
                  child: Text(
                    _rtl ? 'Right to left' : 'Left to right',
                    style: sans(11, weight: FontWeight.w800, color: Dn.gold),
                  ),
                ),
              ),
            ),
          ),
        ),
        const SizedBox(width: 4),
      ],
    ),
  );

  Widget _page(int index) {
    return InteractiveViewer(
      transformationController: _zoomFor(index),
      minScale: 1,
      maxScale: 4,
      // Pans only once zoomed in, so a sideways swipe at normal size turns the page.
      panEnabled: _zoomed,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
        child: Center(
          child: DecoratedBox(
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(6), boxShadow: const [Dn.shadow]),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: Image(
                image: _image(index),
                fit: BoxFit.contain,
                gaplessPlayback: true,
                semanticLabel: 'Page ${index + 1} of $_count',
                frameBuilder: (context, child, frame, sync) =>
                    sync || frame != null ? child : const SizedBox(width: 280, height: 420, child: Skeleton(height: 420, widthFactor: 1, radius: 6)),
                errorBuilder: (context, error, stack) => Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(
                    'Page ${index + 1} could not be loaded. Check the connection and turn back to it.',
                    textAlign: TextAlign.center,
                    style: sans(14, color: Dn.text2, height: 1.45),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _bottomBar(double bottom) {
    final page = _index + 1;
    return Container(
      padding: EdgeInsets.fromLTRB(20, 10, 20, 12 + bottom),
      decoration: const BoxDecoration(
        color: Color(0xE60B0C16),
        border: Border(top: BorderSide(color: Dn.line)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                '$page / $_count',
                style: display(22, color: Dn.text).copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
              ),
              const Spacer(),
              Flexible(
                child: Text(
                  _rtl ? 'Tap the left side for the next page' : 'Tap the right side for the next page',
                  textAlign: TextAlign.right,
                  style: sans(12, color: Dn.text3),
                ),
              ),
            ],
          ),
          // A manga's slider runs right to left, like its pages.
          Directionality(
            textDirection: _rtl ? TextDirection.rtl : TextDirection.ltr,
            child: SliderTheme(
              data: const SliderThemeData(
                trackHeight: 4,
                activeTrackColor: Dn.gold,
                inactiveTrackColor: Dn.ink3,
                thumbColor: Dn.text,
                overlayColor: Color(0x40F5B544),
                thumbShape: RoundSliderThumbShape(enabledThumbRadius: 9, elevation: 0, pressedElevation: 0),
                overlayShape: RoundSliderOverlayShape(overlayRadius: 18),
                activeTickMarkColor: Colors.transparent,
                inactiveTickMarkColor: Colors.transparent,
              ),
              child: Slider(
                padding: const EdgeInsets.symmetric(vertical: 14),
                value: page.toDouble(),
                min: 1,
                max: math.max(2, _count).toDouble(),
                divisions: _count > 1 ? _count - 1 : null,
                semanticFormatterCallback: (v) => 'Page ${v.round()} of $_count',
                onChanged: _count > 1 ? (v) => _goTo(v.round() - 1, animate: false) : null,
              ),
            ),
          ),
          Text('Pinch to zoom. Tap the middle of the page to hide these bars.', style: sans(12, color: Dn.text3)),
        ],
      ),
    );
  }
}
