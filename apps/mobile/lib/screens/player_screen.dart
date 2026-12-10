import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:just_audio/just_audio.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api.dart';
import '../main.dart';
import '../player.dart';
import '../widgets.dart';

/// The colours of the reading page. Text already read is dimmed ([read]), the sentence
/// being spoken is the strongest ink ([strong]) on a soft [band], the rest is [ink].
class ReadingPalette {
  const ReadingPalette({
    required this.name,
    required this.bg,
    required this.panel,
    required this.panel2,
    required this.line,
    required this.ink,
    required this.strong,
    required this.read,
    required this.muted,
    required this.band,
    required this.accent,
    required this.onAccent,
    required this.brightness,
  });

  final String name;
  final Color bg, panel, panel2, line, ink, strong, read, muted, band, accent, onAccent;
  final Brightness brightness;

  static const light = ReadingPalette(
    name: 'Light',
    bg: Color(0xFFF7F4EE),
    panel: Color(0xFFEFEBE3),
    panel2: Color(0xFFE4DED1),
    line: Color(0xFFD6CFC0),
    ink: Color(0xFF1F1B16),
    strong: Color(0xFF120D08),
    read: Color(0xFF6F675B),
    muted: Color(0xFF665E52),
    band: Color(0xFFF6D6BD),
    accent: Color(0xFF9A4A1C),
    onAccent: Color(0xFFFFF8F1),
    brightness: Brightness.light,
  );
  static const sepia = ReadingPalette(
    name: 'Sepia',
    bg: Color(0xFFF1E6D0),
    panel: Color(0xFFEADCC0),
    panel2: Color(0xFFDFCFAE),
    line: Color(0xFFCFBC95),
    ink: Color(0xFF3B2D1E),
    strong: Color(0xFF22160A),
    read: Color(0xFF735F45),
    muted: Color(0xFF66533B),
    band: Color(0xFFE2C48C),
    accent: Color(0xFF8A4318),
    onAccent: Color(0xFFFFF6EA),
    brightness: Brightness.light,
  );
  static const dark = ReadingPalette(
    name: 'Dark',
    bg: Color(0xFF14120F),
    panel: Color(0xFF1D1A16),
    panel2: Color(0xFF29251F),
    line: Color(0xFF38332B),
    ink: Color(0xFFDDD6CA),
    strong: Color(0xFFFFF8EE),
    read: Color(0xFF948B7D),
    muted: Color(0xFFA39A8B),
    band: Color(0x42E0935F), // the accent at 26%
    accent: Color(0xFFE0935F),
    onAccent: Color(0xFF1A120B),
    brightness: Brightness.dark,
  );
  static const all = [light, sepia, dark];
}

const _sizes = [16.0, 18.0, 20.0, 22.0, 24.0];
const _spacings = [1.48, 1.62, 1.8];
const _spacingNames = ['Compact', 'Normal', 'Open'];
const _speeds = [0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0];

String _speedLabel(double speed) => '${speed == speed.roundToDouble() ? speed.round() : speed}×';

/// The read-along player: the book's text follows the voice, with the sentence being spoken highlighted.
class PlayerScreen extends StatefulWidget {
  const PlayerScreen({super.key});

  @override
  State<PlayerScreen> createState() => _PlayerScreenState();
}

class _PlayerScreenState extends State<PlayerScreen> with SingleTickerProviderStateMixin {
  late BookPlayer _player;
  bool _attached = false;
  StreamSubscription<Duration>? _positions;
  final _scroll = ScrollController();
  final _viewport = GlobalKey();
  List<GlobalKey> _paragraphKeys = [];

  /// 1 for a paragraph that opens with an indent (which takes one place in its text), else 0.
  List<int> _leads = [];
  TrackText? _shown;

  /// The sentence being spoken, and the one before it (which is fading back to "read").
  int _active = -1;
  int _previous = -1;
  late final AnimationController _fade = AnimationController(vsync: this, duration: const Duration(milliseconds: 350), value: 1);

  /// Following: the page scrolls by itself to keep the spoken sentence in view.
  bool _following = true;

  /// Once the reader has scrolled away: whether the voice is further down the page.
  bool _voiceBelow = true;

  ReadingPalette? _palette; // null until the saved choice is read; the system's brightness until then
  double _size = 18;
  double _spacing = 1.62;
  bool _coverView = false;

  @override
  void initState() {
    super.initState();
    unawaited(_loadPrefs());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_attached) return;
    _attached = true;
    _player = AppScope.of(context).player;
    _player.addListener(_onPlayer);
    _positions = _player.audio
        .createPositionStream(minPeriod: const Duration(milliseconds: 60), maxPeriod: const Duration(milliseconds: 120))
        .listen(_onPosition);
    _takeText();
  }

  @override
  void dispose() {
    _player.removeListener(_onPlayer);
    _positions?.cancel();
    _scroll.dispose();
    _fade.dispose();
    super.dispose();
  }

  Future<void> _loadPrefs() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    setState(() {
      final name = prefs.getString('reader:page');
      _palette = ReadingPalette.all.where((p) => p.name == name).firstOrNull;
      final size = prefs.getDouble('reader:size');
      if (size != null && _sizes.contains(size)) _size = size;
      final spacing = prefs.getDouble('reader:spacing');
      if (spacing != null && _spacings.contains(spacing)) _spacing = spacing;
      _coverView = prefs.getBool('reader:cover') ?? false;
    });
    _afterLayout(() => _scrollToVoice(animate: false));
  }

  Future<void> _savePrefs() async {
    final prefs = await SharedPreferences.getInstance();
    if (_palette != null) await prefs.setString('reader:page', _palette!.name);
    await prefs.setDouble('reader:size', _size);
    await prefs.setDouble('reader:spacing', _spacing);
    await prefs.setBool('reader:cover', _coverView);
  }

  ReadingPalette get _colors => _palette ?? (MediaQuery.platformBrightnessOf(context) == Brightness.dark ? ReadingPalette.dark : ReadingPalette.light);

  // --- following the voice ------------------------------------------------------

  /// The sentence at the playhead. Before the first one has started, it is the first.
  int _sentenceNow(TrackText text) => math.max(0, text.sentenceAt(_player.audio.position.inMilliseconds / 1000));

  /// A paragraph is indented like a printed page: every one but the first, and the one after a heading.
  bool _indented(TrackText text, int index) => index > 0 && !text.paragraphs[index].heading && !text.paragraphs[index - 1].heading;

  /// Picks up the text of the chapter that is playing. True when it is another page than the one shown.
  bool _takeText() {
    final text = _player.text;
    if (identical(text, _shown)) return false;
    // Another chapter: a fresh page, opened at its top and following the voice.
    _shown = text;
    _paragraphKeys = [for (var i = 0; i < (text?.paragraphs.length ?? 0); i++) GlobalKey()];
    _leads = [for (var i = 0; i < (text?.paragraphs.length ?? 0); i++) _indented(text!, i) ? 1 : 0];
    _previous = -1;
    _active = text == null || text.sentences.isEmpty ? -1 : _sentenceNow(text);
    _following = true;
    return true;
  }

  void _onPlayer() {
    if (!mounted) return;
    if (_takeText()) {
      if (_scroll.hasClients) _scroll.jumpTo(0);
      _afterLayout(() => _scrollToVoice(animate: false));
    }
    setState(() {});
  }

  void _onPosition(Duration position) {
    final text = _shown;
    if (text == null || text.sentences.isEmpty || !mounted) return;
    final at = math.max(0, text.sentenceAt(position.inMilliseconds / 1000));
    if (at == _active) return;
    setState(() {
      _previous = _active;
      _active = at;
    });
    _fade.forward(from: 0);
    if (_following) {
      _afterLayout(_scrollToVoice);
    } else {
      _afterLayout(_findVoice);
    }
  }

  void _afterLayout(VoidCallback action) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) action();
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  /// Where the top of sentence [index] is, measured from the top of the visible page.
  double? _sentenceTop(int index) {
    final text = _shown;
    final view = _viewport.currentContext?.findRenderObject();
    if (text == null || text.sentences.isEmpty || view is! RenderBox || index >= text.sentences.length) return null;
    final sentence = text.sentences[math.max(0, index)];
    final paragraph = _paragraphKeys[sentence.paragraph].currentContext?.findRenderObject();
    if (paragraph is! RenderParagraph || !paragraph.attached || !paragraph.hasSize) return null;
    final lead = _leads[sentence.paragraph];
    final boxes = paragraph.getBoxesForSelection(
      TextSelection(baseOffset: sentence.from + lead, extentOffset: sentence.to + lead),
      boxHeightStyle: ui.BoxHeightStyle.max,
    );
    final top = boxes.isEmpty ? 0.0 : boxes.map((b) => b.top).reduce(math.min);
    return paragraph.localToGlobal(Offset(0, top), ancestor: view).dy;
  }

  /// Glide the page so the spoken line sits about 30% down: what was just read stays
  /// above it, and the next few lines are below.
  void _scrollToVoice({bool animate = true}) {
    if (!_scroll.hasClients || !_following) return;
    final top = _sentenceTop(_active);
    final view = _viewport.currentContext?.findRenderObject();
    if (top == null || view is! RenderBox) return;
    final target = (_scroll.offset + top - view.size.height * 0.3).clamp(0.0, _scroll.position.maxScrollExtent);
    if ((target - _scroll.offset).abs() < 1) return;
    if (animate && !MediaQuery.disableAnimationsOf(context)) {
      unawaited(_scroll.animateTo(target, duration: const Duration(milliseconds: 450), curve: Curves.easeOutCubic));
    } else {
      _scroll.jumpTo(target);
    }
  }

  /// While the reader is elsewhere on the page: is the voice above or below? The pill's arrow points there.
  void _findVoice() {
    if (_following) return;
    final top = _sentenceTop(_active);
    final view = _viewport.currentContext?.findRenderObject();
    if (top == null || view is! RenderBox) return;
    final below = top > view.size.height * 0.5;
    if (below != _voiceBelow) setState(() => _voiceBelow = below);
  }

  void _follow() {
    setState(() => _following = true);
    _afterLayout(_scrollToVoice);
  }

  bool _onScroll(ScrollNotification notification) {
    if (notification.metrics.axis != Axis.vertical) return false;
    // A drag by hand stops the page following; the voice and the highlight carry on.
    if (notification is ScrollStartNotification && notification.dragDetails != null && _following) {
      setState(() => _following = false);
    }
    if (!_following && notification is ScrollUpdateNotification) _findVoice();
    return false;
  }

  void _tapParagraph(int paragraphIndex, Offset local) {
    final text = _shown;
    final render = _paragraphKeys[paragraphIndex].currentContext?.findRenderObject();
    if (text == null || render is! RenderParagraph) return;
    final offset = render.getPositionForOffset(local).offset - _leads[paragraphIndex];
    final paragraph = text.paragraphs[paragraphIndex];
    var chosen = -1;
    for (var i = paragraph.firstSentence; i < paragraph.firstSentence + paragraph.sentenceCount; i++) {
      if (offset >= text.sentences[i].from || chosen < 0) chosen = i;
    }
    if (chosen < 0) return;
    unawaited(_player.seekToSentence(chosen));
    _follow();
  }

  void _setView({required bool cover}) {
    if (cover == _coverView) return;
    setState(() {
      _coverView = cover;
      _following = true;
    });
    unawaited(_savePrefs());
    if (!cover) _afterLayout(() => _scrollToVoice(animate: false));
  }

  // --- the page ---------------------------------------------------------------------

  Widget _page(TrackText text, ReadingPalette c) {
    final book = _player.book!;
    final track = _player.currentTrack;
    final opensWithHeading = text.paragraphs.isNotEmpty && text.paragraphs.first.heading;
    return NotificationListener<ScrollNotification>(
      onNotification: _onScroll,
      child: SingleChildScrollView(
        controller: _scroll,
        padding: const EdgeInsets.fromLTRB(24, 22, 24, 150),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              book.title.toUpperCase(),
              textAlign: TextAlign.center,
              style: sans(12, weight: FontWeight.w600, color: c.muted, spacing: 1.92, height: 1.4),
            ),
            const SizedBox(height: 10),
            // The chapter's own heading is spoken, so it is part of the text; a chapter without one gets its title.
            if (opensWithHeading)
              _paragraph(text, 0, c)
            else if (track != null)
              Text(
                track.title,
                textAlign: TextAlign.center,
                style: serif(28, weight: FontWeight.w500, color: c.strong, height: 1.2),
              ),
            const SizedBox(height: 10),
            Center(child: Container(width: 40, height: 1, color: c.line)),
            const SizedBox(height: 26),
            for (var p = opensWithHeading ? 1 : 0; p < text.paragraphs.length; p++) _paragraph(text, p, c),
          ],
        ),
      ),
    );
  }

  Widget _paragraph(TrackText text, int index, ReadingPalette c) {
    final paragraph = text.paragraphs[index];
    final first = paragraph.firstSentence;
    final last = first + paragraph.sentenceCount - 1;
    final lead = _leads[index];
    final heading = paragraph.heading;
    final TextStyle style;
    if (!heading) {
      style = serif(_size, color: c.ink, height: _spacing);
    } else if (index == 0) {
      style = serif(28, weight: FontWeight.w500, color: c.strong, height: 1.2);
    } else {
      style = serif(_size * 1.2, weight: FontWeight.w500, color: c.strong, height: 1.3);
    }
    // A heading keeps its ink once it has been read; only its band comes and goes.
    final toCome = heading ? c.strong : c.ink;
    final read = heading ? c.strong : c.read;
    final key = _paragraphKeys[index];

    Widget build(double t) {
      final spans = <InlineSpan>[if (lead == 1) WidgetSpan(child: SizedBox(width: _size * 1.4))];
      final bands = <_Band>[];
      var cursor = 0;
      for (var i = first; i <= last; i++) {
        final s = text.sentences[i];
        if (s.from > cursor) spans.add(TextSpan(text: paragraph.text.substring(cursor, s.from)));
        Color color;
        if (i == _active) {
          color = Color.lerp(toCome, c.strong, t)!;
          bands.add(_Band(s.from + lead, s.to + lead, c.band.withValues(alpha: c.band.a * t)));
        } else if (i == _previous && i < _active) {
          color = Color.lerp(c.strong, read, t)!;
          if (t < 1) bands.add(_Band(s.from + lead, s.to + lead, c.band.withValues(alpha: c.band.a * (1 - t))));
        } else {
          color = i < _active ? read : toCome;
        }
        spans.add(
          TextSpan(
            text: paragraph.text.substring(s.from, s.to),
            style: TextStyle(color: color),
          ),
        );
        cursor = s.to;
      }
      if (cursor < paragraph.text.length) spans.add(TextSpan(text: paragraph.text.substring(cursor)));
      return CustomPaint(
        painter: bands.isEmpty ? null : _BandPainter(key, bands),
        child: Text.rich(
          TextSpan(children: spans),
          key: key,
          style: style,
          textAlign: heading ? TextAlign.center : TextAlign.start,
        ),
      );
    }

    final changing = (_active >= first && _active <= last) || (_previous >= first && _previous <= last);
    return Padding(
      padding: EdgeInsets.only(top: heading && index > 0 ? _size * 1.4 : 0, bottom: heading && index > 0 ? _size * 0.7 : 0),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapUp: (details) => _tapParagraph(index, details.localPosition),
        // Only the paragraphs whose colours are cross-fading rebuild on every frame.
        child: changing ? AnimatedBuilder(animation: _fade, builder: (_, _) => build(_fade.value)) : build(1),
      ),
    );
  }

  /// What to say in place of the page when a chapter has no text to show.
  String? _noTextNote() {
    final track = _player.currentTrack;
    if (_player.textLoading) return 'Opening the page…';
    if (track != null && !track.hasText) return 'This chapter was narrated before read-along existed, so it has no text to follow.';
    if (track != null && _shown == null) return 'The text of this chapter could not be loaded. The audio still plays.';
    return null;
  }

  Widget _cover(ReadingPalette c) {
    final book = _player.book!;
    final text = _shown;
    final spoken = text != null && _active >= 0 && _active < text.sentences.length ? text.sentenceText(_active) : null;
    final voice = _player.voiceName;
    return LayoutBuilder(
      builder: (context, box) => SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: math.max(0, box.maxHeight - 24)),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              DecoratedBox(
                decoration: const BoxDecoration(
                  boxShadow: [BoxShadow(color: Color(0x59000000), blurRadius: 40, offset: Offset(0, 18))],
                ),
                child: Cover(book, width: 208, radius: 6),
              ),
              const SizedBox(height: 20),
              Text(
                book.title,
                textAlign: TextAlign.center,
                style: serif(22, weight: FontWeight.w500, color: c.strong, height: 1.25),
              ),
              const SizedBox(height: 4),
              Text(
                [book.authorLine, if (voice != null) 'read by $voice'].join(' · '),
                textAlign: TextAlign.center,
                style: sans(14, color: c.muted),
              ),
              const SizedBox(height: 20),
              ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 72),
                child: spoken != null
                    ? Text(
                        spoken,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.center,
                        style: serif(15, color: c.ink, height: 1.55, style: FontStyle.italic),
                      )
                    : Text(
                        _noTextNote() ?? '',
                        textAlign: TextAlign.center,
                        style: sans(14, color: c.muted, height: 1.5),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  // --- sheets -----------------------------------------------------------------------

  /// A sheet over the player, in the page's own colours. [body] is rebuilt when the colours change.
  Future<void> _sheet({
    required String title,
    String? subtitle,
    double side = 20,
    required Widget Function(BuildContext sheetContext, ReadingPalette colors, StateSetter refresh) body,
  }) {
    return showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      barrierColor: const Color(0x8C0A0806),
      elevation: 0,
      isScrollControlled: true,
      builder: (sheetContext) => StatefulBuilder(
        builder: (sheetContext, refresh) {
          final c = _colors; // the page colour may change while the sheet is open
          final screen = MediaQuery.sizeOf(sheetContext);
          return Container(
            constraints: BoxConstraints(maxHeight: math.min(640, screen.height * 0.8)),
            decoration: BoxDecoration(
              color: c.panel,
              borderRadius: const BorderRadius.vertical(top: Radius.circular(22)),
              boxShadow: const [BoxShadow(color: Color(0x59000000), blurRadius: 40, offset: Offset(0, -12))],
            ),
            padding: EdgeInsets.fromLTRB(side, 10, side, 20 + MediaQuery.paddingOf(sheetContext).bottom),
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
                Padding(
                  padding: EdgeInsets.symmetric(horizontal: 20 - side),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Semantics(
                              header: true,
                              child: Text(
                                title,
                                style: serif(22, weight: FontWeight.w500, color: c.strong, height: 1.25),
                              ),
                            ),
                            if (subtitle != null)
                              Padding(
                                padding: const EdgeInsets.only(top: 2),
                                child: Text(subtitle, style: sans(13, color: c.muted)),
                              ),
                          ],
                        ),
                      ),
                      RoundIconButton(
                        BkIcons.x,
                        iconSize: 20,
                        color: c.ink,
                        background: c.panel2,
                        tooltip: 'Close',
                        onPressed: () => Navigator.of(sheetContext).pop(),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                Flexible(child: body(sheetContext, c, refresh)),
              ],
            ),
          );
        },
      ),
    );
  }

  /// One row of a sheet's list: a chapter, a sleep time.
  Widget _sheetRow({required ReadingPalette c, required bool on, required VoidCallback onTap, required List<Widget> children}) => Padding(
    padding: const EdgeInsets.only(bottom: 2),
    child: Material(
      color: on ? c.panel2 : Colors.transparent,
      borderRadius: BorderRadius.circular(12),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 52),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: Row(children: children),
        ),
      ),
    ),
  );

  void _openChapters() {
    final tracks = _player.tracks;
    final current = _player.audio.currentIndex ?? 0;
    final seconds = tracks.fold<double>(0, (sum, t) => sum + t.seconds);
    final list = ScrollController(initialScrollOffset: math.max(0, (current - 3) * 54.0));
    _sheet(
      title: 'Chapters',
      subtitle: [plural(tracks.length, 'chapter'), spokenLength(seconds), if (_player.voiceName != null) 'read by ${_player.voiceName}'].join(' · '),
      side: 12,
      body: (sheetContext, c, _) => ListView.builder(
        controller: list,
        shrinkWrap: true,
        padding: EdgeInsets.zero,
        itemCount: tracks.length,
        itemBuilder: (_, i) {
          final track = tracks[i];
          final on = i == current;
          final length = Duration(milliseconds: (track.seconds * 1000).round());
          return _sheetRow(
            c: c,
            on: on,
            onTap: () {
              Navigator.of(sheetContext).pop();
              unawaited(_player.playTrack(i));
              _follow();
            },
            children: [
              SizedBox(
                width: 24,
                child: Text(
                  '${i + 1}',
                  style: sans(14, weight: FontWeight.w600, color: on ? c.accent : c.muted, tabular: true),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      track.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: serif(17, color: c.ink, height: 1.3),
                    ),
                    if (on)
                      StreamBuilder<Duration>(
                        stream: _player.audio.positionStream,
                        builder: (_, snapshot) => Text(
                          'Reading now · ${clock(snapshot.data ?? _player.audio.position)} of ${clock(_player.audio.duration ?? length)}',
                          style: sans(12, weight: FontWeight.w600, color: c.accent, tabular: true),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Text(clock(length), style: sans(13, color: c.muted, tabular: true)),
            ],
          );
        },
      ),
    ).whenComplete(list.dispose);
  }

  void _openTextSettings() {
    _sheet(
      title: 'Text',
      body: (sheetContext, c, refresh) {
        void change(VoidCallback apply) {
          setState(apply);
          refresh(() {});
          unawaited(_savePrefs());
          // After a size change the page re-centres on the voice.
          _afterLayout(() => _scrollToVoice(animate: false));
        }

        Widget label(String text, [String? value]) => Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  text,
                  style: sans(13, weight: FontWeight.w600, color: c.muted),
                ),
              ),
              if (value != null)
                Text(
                  value,
                  style: sans(13, weight: FontWeight.w600, color: c.muted, tabular: true),
                ),
            ],
          ),
        );

        Widget sizeButton({required bool larger}) {
          final at = _sizes.indexOf(_size);
          final next = at + (larger ? 1 : -1);
          final can = next >= 0 && next < _sizes.length;
          return Semantics(
            button: true,
            enabled: can,
            label: larger ? 'Larger text' : 'Smaller text',
            excludeSemantics: true,
            child: Material(
              color: c.panel2,
              borderRadius: BorderRadius.circular(12),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: can ? () => change(() => _size = _sizes[next]) : null,
                child: SizedBox(
                  width: 52,
                  height: 48,
                  child: Center(
                    child: Text('A', style: serif(larger ? 24 : 15, color: can ? c.ink : c.muted.withValues(alpha: 0.5), height: 1)),
                  ),
                ),
              ),
            ),
          );
        }

        return SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 6),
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
                            onTap: () => change(() => _palette = p),
                            child: SizedBox(
                              height: 76,
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Text('Aa', style: serif(22, color: p.ink, height: 1.2)),
                                  const SizedBox(height: 2),
                                  Text(
                                    p.name,
                                    style: sans(13, weight: FontWeight.w600, color: p.ink),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 18),
              label('Text size', '${_size.round()} px'),
              Row(
                children: [
                  sizeButton(larger: false),
                  const SizedBox(width: 12),
                  Expanded(
                    child: ExcludeSemantics(
                      child: Row(
                        children: [
                          for (final (i, size) in _sizes.indexed) ...[
                            if (i > 0) const SizedBox(width: 6),
                            Expanded(
                              child: Container(
                                height: 6,
                                decoration: BoxDecoration(color: size <= _size ? c.accent : c.line, borderRadius: BorderRadius.circular(3)),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  sizeButton(larger: true),
                ],
              ),
              const SizedBox(height: 18),
              label('Line spacing'),
              Segmented<double>(
                choices: [for (var i = 0; i < _spacings.length; i++) (_spacings[i], _spacingNames[i])],
                selected: _spacing,
                onSelected: (spacing) => change(() => _spacing = spacing),
                track: c.panel2,
                ink: c.ink,
                accent: c.accent,
                onAccent: c.onAccent,
              ),
              const SizedBox(height: 6),
            ],
          ),
        );
      },
    );
  }

  void _openSleep() {
    _sheet(
      title: 'Sleep timer',
      subtitle: 'The voice stops by itself.',
      side: 12,
      body: (sheetContext, c, _) => ListView(
        shrinkWrap: true,
        padding: EdgeInsets.zero,
        children: [
          for (final option in SleepTimer.values)
            _sheetRow(
              c: c,
              on: _player.sleep == option,
              onTap: () {
                _player.setSleep(option);
                Navigator.of(sheetContext).pop();
              },
              children: [
                Expanded(
                  child: Text(
                    option.label,
                    style: sans(16, weight: _player.sleep == option ? FontWeight.w600 : FontWeight.w400, color: c.ink),
                  ),
                ),
                if (_player.sleep == option) BkIcon(BkIcons.check, size: 20, color: c.accent),
              ],
            ),
        ],
      ),
    );
  }

  void _openSpeed() {
    _sheet(
      title: 'Speed',
      body: (sheetContext, c, refresh) {
        final speed = _player.audio.speed;
        Widget choice(double s) {
          final on = (s - speed).abs() < 0.001;
          return Expanded(
            child: Semantics(
              button: true,
              selected: on,
              child: Material(
                color: on ? c.accent : c.panel2,
                borderRadius: BorderRadius.circular(12),
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  onTap: () {
                    unawaited(_player.audio.setSpeed(s));
                    Navigator.of(sheetContext).pop();
                  },
                  child: SizedBox(
                    height: 48,
                    child: Center(
                      child: Text(
                        _speedLabel(s),
                        style: sans(15, weight: FontWeight.w600, color: on ? c.onAccent : c.ink),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        }

        return Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const SizedBox(height: 6),
            for (var row = 0; row < _speeds.length; row += 4) ...[
              if (row > 0) const SizedBox(height: 8),
              Row(
                children: [
                  for (var i = row; i < row + 4; i++) ...[if (i > row) const SizedBox(width: 8), choice(_speeds[i])],
                ],
              ),
            ],
            const SizedBox(height: 6),
          ],
        );
      },
    );
  }

  // --- the screen --------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final book = _player.book;
    if (book == null) return const Scaffold(body: EmptyNote('Nothing is loaded.'));
    final c = _colors;
    final audio = _player.audio;
    final track = _player.currentTrack;
    final text = _shown;
    final showPage = !_coverView && text != null;
    final dark = c.brightness == Brightness.dark;

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle(
        statusBarColor: Colors.transparent,
        statusBarIconBrightness: dark ? Brightness.light : Brightness.dark,
        statusBarBrightness: c.brightness,
        systemNavigationBarColor: c.panel,
        systemNavigationBarDividerColor: c.panel,
        systemNavigationBarIconBrightness: dark ? Brightness.light : Brightness.dark,
      ),
      child: Theme(
        data: buildTheme(c.brightness),
        child: Scaffold(
          backgroundColor: c.bg,
          body: AnimatedContainer(
            duration: const Duration(milliseconds: 300),
            color: c.bg,
            child: SafeArea(
              bottom: false,
              child: Column(
                children: [
                  // Top bar: close, text or cover, text settings.
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                    child: Row(
                      children: [
                        RoundIconButton(BkIcons.down, color: c.ink, tooltip: 'Close player', onPressed: () => Navigator.of(context).maybePop()),
                        Expanded(
                          child: Center(
                            child: Segmented<bool>(
                              pill: true,
                              choices: const [(false, 'Text'), (true, 'Cover')],
                              selected: _coverView,
                              onSelected: (cover) => _setView(cover: cover),
                              track: c.panel2,
                              ink: c.ink,
                              accent: c.accent,
                              onAccent: c.onAccent,
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: 'Text settings',
                          constraints: const BoxConstraints.tightFor(width: 44, height: 44),
                          padding: EdgeInsets.zero,
                          icon: Text(
                            'Aa',
                            style: serif(20, weight: FontWeight.w500, color: c.ink, height: 1.1),
                          ),
                          onPressed: _openTextSettings,
                        ),
                      ],
                    ),
                  ),

                  // The page, or the cover.
                  Expanded(
                    child: Stack(
                      key: _viewport,
                      children: [
                        Positioned.fill(
                          child: showPage
                              ? _page(text, c)
                              : _coverView
                              ? _cover(c)
                              : Center(
                                  child: Padding(
                                    padding: const EdgeInsets.all(32),
                                    child: Text(
                                      _noTextNote() ?? '',
                                      textAlign: TextAlign.center,
                                      style: sans(15, color: c.muted, height: 1.5),
                                    ),
                                  ),
                                ),
                        ),
                        if (showPage) ...[
                          // The text fades out under the top bar and above the controls.
                          Positioned(top: 0, left: 0, right: 0, height: 32, child: _Fade(from: c.bg, down: true)),
                          Positioned(bottom: 0, left: 0, right: 0, height: 64, child: _Fade(from: c.bg, down: false)),
                        ],
                        if (showPage && !_following)
                          Positioned(
                            left: 0,
                            right: 0,
                            bottom: 14,
                            child: Center(
                              child: _Pill(colors: c, below: _voiceBelow, onPressed: _follow),
                            ),
                          ),
                      ],
                    ),
                  ),

                  // Controls.
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 300),
                    decoration: BoxDecoration(
                      color: c.panel,
                      border: Border(top: BorderSide(color: c.line)),
                    ),
                    padding: EdgeInsets.fromLTRB(16, 8, 16, 18 + MediaQuery.paddingOf(context).bottom),
                    child: Material(
                      type: MaterialType.transparency,
                      child: Column(
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Align(
                                  alignment: Alignment.centerLeft,
                                  child: Semantics(
                                    button: true,
                                    label:
                                        '${track?.title ?? book.title}, chapter ${(audio.currentIndex ?? 0) + 1} of ${_player.tracks.length}, open chapter list',
                                    excludeSemantics: true,
                                    child: InkWell(
                                      borderRadius: BorderRadius.circular(10),
                                      onTap: _openChapters,
                                      child: ConstrainedBox(
                                        constraints: const BoxConstraints(minHeight: 44),
                                        child: Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            BkIcon(BkIcons.list, size: 20, color: c.ink),
                                            const SizedBox(width: 8),
                                            Flexible(
                                              child: Text(
                                                track?.title ?? book.title,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: sans(15, weight: FontWeight.w600, color: c.ink),
                                              ),
                                            ),
                                            const SizedBox(width: 6),
                                            Text(
                                              '${(audio.currentIndex ?? 0) + 1} of ${_player.tracks.length}',
                                              style: sans(15, color: c.muted, tabular: true),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 12),
                              _Reading(playing: audio.playing, voice: _player.voiceName, colors: c),
                            ],
                          ),
                          _SeekBar(
                            audio: audio,
                            colors: c,
                            fallback: Duration(milliseconds: ((track?.seconds ?? 0) * 1000).round()),
                            onSeek: () {
                              if (!_following) _follow();
                            },
                          ),
                          const SizedBox(height: 8),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              StreamBuilder<double>(
                                stream: audio.speedStream,
                                builder: (context, snapshot) => _LabelledButton(
                                  tooltip: 'Playback speed, ${_speedLabel(snapshot.data ?? audio.speed)}',
                                  onPressed: _openSpeed,
                                  top: Text(
                                    _speedLabel(snapshot.data ?? audio.speed),
                                    style: sans(17, weight: FontWeight.w700, color: c.ink, height: 1.2),
                                  ),
                                  label: 'Speed',
                                  colors: c,
                                ),
                              ),
                              _RoundControl(
                                tooltip: 'Back 15 seconds',
                                onPressed: () {
                                  unawaited(_player.skip(const Duration(seconds: -15)));
                                  _follow();
                                },
                                child: BkIcon(BkIcons.back15, size: 34, color: c.ink),
                              ),
                              _RoundControl(
                                tooltip: audio.playing ? 'Pause' : 'Play',
                                size: 68,
                                background: c.accent,
                                onPressed: () => audio.playing ? audio.pause() : audio.play(),
                                child: BkIcon(audio.playing ? BkIcons.pause : BkIcons.play, size: 28, color: c.onAccent),
                              ),
                              _RoundControl(
                                tooltip: 'Forward 30 seconds',
                                onPressed: () {
                                  unawaited(_player.skip(const Duration(seconds: 30)));
                                  _follow();
                                },
                                child: BkIcon(BkIcons.fwd30, size: 34, color: c.ink),
                              ),
                              _LabelledButton(
                                tooltip: _player.sleep == SleepTimer.off ? 'Sleep timer' : 'Sleep timer: ${_player.sleep.label}',
                                onPressed: _openSleep,
                                top: BkIcon(BkIcons.moon, size: 21, color: _player.sleep == SleepTimer.off ? c.ink : c.accent),
                                label: _player.sleep.short,
                                colors: c,
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// One stretch of a paragraph's text to put a band behind.
class _Band {
  const _Band(this.from, this.to, this.color);
  final int from, to;
  final Color color;

  @override
  bool operator ==(Object other) => other is _Band && other.from == from && other.to == to && other.color == color;

  @override
  int get hashCode => Object.hash(from, to, color);
}

/// Paints the highlight behind the spoken sentence: one rounded band for each line it runs over.
class _BandPainter extends CustomPainter {
  _BandPainter(this.paragraph, this.bands);
  final GlobalKey paragraph;
  final List<_Band> bands;

  @override
  void paint(Canvas canvas, Size size) {
    final render = paragraph.currentContext?.findRenderObject();
    if (render is! RenderParagraph || !render.hasSize) return;
    for (final band in bands) {
      final boxes = render.getBoxesForSelection(
        TextSelection(baseOffset: band.from, extentOffset: band.to),
        boxHeightStyle: ui.BoxHeightStyle.max,
      );
      // A line can come back as several boxes; they are joined into one band.
      final lines = <Rect>[];
      for (final box in boxes) {
        final rect = box.toRect();
        if (rect.width <= 0) continue;
        final at = lines.indexWhere((line) => (line.center.dy - rect.center.dy).abs() < line.height / 2);
        if (at < 0) {
          lines.add(rect);
        } else {
          lines[at] = lines[at].expandToInclude(rect);
        }
      }
      // Drawn as one shape: where the bands of two lines touch, a see-through colour is not laid on twice.
      var shape = Path();
      for (final line in lines) {
        shape = Path.combine(PathOperation.union, shape, Path()..addRRect(RRect.fromRectAndRadius(line, const Radius.circular(4))));
      }
      canvas.drawPath(shape, Paint()..color = band.color);
    }
  }

  @override
  bool shouldRepaint(_BandPainter old) {
    if (old.bands.length != bands.length) return true;
    for (var i = 0; i < bands.length; i++) {
      if (old.bands[i] != bands[i]) return true;
    }
    return false;
  }
}

/// The page colour fading to nothing, over the top or bottom edge of the text.
class _Fade extends StatelessWidget {
  const _Fade({required this.from, required this.down});
  final Color from;
  final bool down;

  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: down ? Alignment.topCenter : Alignment.bottomCenter,
          end: down ? Alignment.bottomCenter : Alignment.topCenter,
          colors: [from, from.withValues(alpha: 0)],
        ),
      ),
    ),
  );
}

/// "Back to the voice": shown once the reader has scrolled away. Its arrow points to where the voice is.
class _Pill extends StatelessWidget {
  const _Pill({required this.colors, required this.below, required this.onPressed});
  final ReadingPalette colors;
  final bool below;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: const BoxDecoration(
      borderRadius: BorderRadius.all(Radius.circular(22)),
      boxShadow: [BoxShadow(color: Color(0x4D000000), blurRadius: 22, offset: Offset(0, 8))],
    ),
    child: Material(
      color: colors.accent,
      shape: const StadiumBorder(),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onPressed,
        child: Container(
          height: 44,
          padding: const EdgeInsets.only(left: 14, right: 18),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              BkIcon(below ? BkIcons.arrowDown : BkIcons.arrowUp, size: 18, color: colors.onAccent),
              const SizedBox(width: 8),
              Text(
                'Back to the voice',
                style: sans(14, weight: FontWeight.w600, color: colors.onAccent),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// The chapter's bar, which can be dragged, with the time gone and the time left under it.
class _SeekBar extends StatefulWidget {
  const _SeekBar({required this.audio, required this.colors, required this.fallback, required this.onSeek});
  final AudioPlayer audio;
  final ReadingPalette colors;

  /// The chapter's length as the server gave it, until the player knows it.
  final Duration fallback;
  final VoidCallback onSeek;

  @override
  State<_SeekBar> createState() => _SeekBarState();
}

class _SeekBarState extends State<_SeekBar> {
  /// Where the thumb is while a finger holds it, in milliseconds.
  double? _dragged;

  @override
  Widget build(BuildContext context) {
    final c = widget.colors;
    final audio = widget.audio;
    return StreamBuilder<Duration>(
      stream: audio.positionStream,
      builder: (context, snapshot) {
        final total = audio.duration ?? widget.fallback;
        final max = math.max(1.0, total.inMilliseconds.toDouble());
        final played = (snapshot.data ?? audio.position).inMilliseconds.toDouble().clamp(0.0, max);
        final shown = Duration(milliseconds: (_dragged ?? played).round());
        final small = sans(12, color: c.muted, tabular: true);
        return Column(
          children: [
            SliderTheme(
              data: SliderThemeData(
                trackHeight: 4,
                activeTrackColor: c.accent,
                inactiveTrackColor: c.panel2,
                thumbColor: c.accent,
                overlayColor: c.accent.withValues(alpha: 0.16),
                trackShape: const RoundedRectSliderTrackShape(),
                thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6, elevation: 0, pressedElevation: 0),
                overlayShape: const RoundSliderOverlayShape(overlayRadius: 16),
              ),
              child: Slider(
                padding: const EdgeInsets.symmetric(vertical: 10),
                value: (_dragged ?? played).clamp(0.0, max),
                max: max,
                semanticFormatterCallback: (v) => '${clock(Duration(milliseconds: v.round()))} of ${clock(total)}',
                onChanged: (v) => setState(() => _dragged = v),
                onChangeEnd: (v) {
                  unawaited(audio.seek(Duration(milliseconds: v.round())));
                  setState(() => _dragged = null);
                  widget.onSeek();
                },
              ),
            ),
            Row(
              children: [
                Text(clock(shown), style: small),
                const Spacer(),
                Text('−${clock(total > shown ? total - shown : Duration.zero)} left in chapter', style: small),
              ],
            ),
          ],
        );
      },
    );
  }
}

/// A plain round control: the skip arrows and the play button.
class _RoundControl extends StatelessWidget {
  const _RoundControl({required this.tooltip, required this.onPressed, required this.child, this.size = 56, this.background});
  final String tooltip;
  final VoidCallback onPressed;
  final Widget child;
  final double size;
  final Color? background;

  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: tooltip,
    onPressed: onPressed,
    padding: EdgeInsets.zero,
    constraints: BoxConstraints.tightFor(width: size, height: size),
    style: IconButton.styleFrom(backgroundColor: background, tapTargetSize: MaterialTapTargetSize.shrinkWrap),
    icon: child,
  );
}

/// Speed and sleep: something on top, with a small word under it.
class _LabelledButton extends StatelessWidget {
  const _LabelledButton({required this.tooltip, required this.onPressed, required this.top, required this.label, required this.colors});
  final String tooltip;
  final VoidCallback onPressed;
  final Widget top;
  final String label;
  final ReadingPalette colors;

  @override
  Widget build(BuildContext context) => Tooltip(
    message: tooltip,
    child: Semantics(
      button: true,
      label: tooltip,
      excludeSemantics: true,
      child: InkWell(
        borderRadius: BorderRadius.circular(28),
        onTap: onPressed,
        child: SizedBox(
          width: 56,
          height: 56,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              top,
              const SizedBox(height: 2),
              Text(
                label,
                maxLines: 1,
                softWrap: false,
                overflow: TextOverflow.visible,
                style: sans(11, color: colors.muted),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// "Heart is reading", with three bars that move while the voice speaks.
class _Reading extends StatefulWidget {
  const _Reading({required this.playing, required this.voice, required this.colors});
  final bool playing;
  final String? voice;
  final ReadingPalette colors;

  @override
  State<_Reading> createState() => _ReadingState();
}

class _ReadingState extends State<_Reading> with SingleTickerProviderStateMixin {
  late final AnimationController _beat = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(_Reading old) {
    super.didUpdateWidget(old);
    _sync();
  }

  void _sync() {
    final move = widget.playing && !MediaQuery.disableAnimationsOf(context);
    if (move && !_beat.isAnimating) {
      _beat.repeat();
    } else if (!move && _beat.isAnimating) {
      _beat.stop();
    }
  }

  @override
  void dispose() {
    _beat.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.colors;
    final label = widget.playing ? (widget.voice == null ? 'Reading' : '${widget.voice} is reading') : 'Paused';
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        ExcludeSemantics(
          child: SizedBox(
            height: 14,
            child: AnimatedBuilder(
              animation: _beat,
              builder: (_, _) => Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  for (var i = 0; i < 3; i++)
                    Container(
                      width: 3,
                      // Each bar swells and sinks in turn, a third of a beat apart.
                      height: 14 * (0.3 + 0.7 * (0.5 - 0.5 * math.cos((_beat.value + i / 3) * 2 * math.pi))),
                      margin: EdgeInsets.only(left: i == 0 ? 0 : 2),
                      decoration: BoxDecoration(color: c.accent, borderRadius: BorderRadius.circular(2)),
                    ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(width: 8),
        Text(label, maxLines: 1, style: sans(13, color: c.muted)),
      ],
    );
  }
}
