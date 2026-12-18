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
import '../palette.dart';
import '../player.dart';
import '../widgets.dart';

const _sizes = [16.0, 17.5, 19.0, 21.0, 23.0];
const _quickSpeeds = [0.8, 1.0, 1.25, 1.5, 2.0];
const _allSpeeds = [0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0];

String _speedLabel(double speed) => '${speed == speed.roundToDouble() ? speed.round() : speed}×';

/// Text already read, the spoken sentence, and what is still to come.
const _readInk = Dn.text3;
const _spokenInk = Dn.text;
const _comingInk = Dn.text2;

/// The full-screen player: the cover glowing, the read-along text flowing as prose with the spoken
/// sentence lit in violet and the word being said underlined in gold, and the controls.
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
  TrackText? _shown;

  /// The sentence being spoken, the one before it (fading back to "read"), and the word being said.
  int _active = -1;
  int _previous = -1;
  Word? _word;
  late final AnimationController _fade = AnimationController(vsync: this, duration: const Duration(milliseconds: 300), value: 1);

  /// Paragraph widgets kept from the last build: only the ones whose highlight changed are made again.
  final Map<int, Widget> _built = {};

  bool _following = true;
  bool _voiceBelow = true;
  bool _expanded = false;
  double _size = 19;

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
      final size = prefs.getDouble('reader:size2');
      if (size != null && _sizes.contains(size)) _size = size;
      _expanded = prefs.getBool('reader:expanded') ?? false;
      _built.clear();
    });
    _afterLayout(() => _scrollToVoice(animate: false));
  }

  Future<void> _savePrefs() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setDouble('reader:size2', _size);
    await prefs.setBool('reader:expanded', _expanded);
  }

  // --- following the voice --------------------------------------------------------

  double get _seconds => _player.audio.position.inMilliseconds / 1000;

  int _sentenceNow(TrackText text) => math.max(0, text.sentenceAt(_seconds));

  Word? _wordNow(TrackText text, int sentence, double seconds) {
    if (sentence < 0 || sentence >= text.sentences.length) return null;
    final s = text.sentences[sentence];
    return text.paragraphs[s.paragraph].wordAt(seconds, s.from, s.to);
  }

  bool _takeText() {
    final text = _player.text;
    if (identical(text, _shown)) return false;
    _shown = text;
    _paragraphKeys = [for (var i = 0; i < (text?.paragraphs.length ?? 0); i++) GlobalKey()];
    _built.clear();
    _previous = -1;
    _active = text == null || text.sentences.isEmpty ? -1 : _sentenceNow(text);
    _word = text == null ? null : _wordNow(text, _active, _seconds);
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

  void _forget(int sentence) {
    final text = _shown;
    if (text == null || sentence < 0 || sentence >= text.sentences.length) return;
    _built.remove(text.sentences[sentence].paragraph);
  }

  void _onPosition(Duration position) {
    final text = _shown;
    if (text == null || text.sentences.isEmpty || !mounted) return;
    final seconds = position.inMilliseconds / 1000;
    final at = math.max(0, text.sentenceAt(seconds));
    final word = _wordNow(text, at, seconds);
    if (at == _active && identical(word, _word)) return;
    final moved = at != _active;
    setState(() {
      if (moved) {
        _forget(_previous);
        _previous = _active;
        _active = at;
      }
      _word = word;
      _forget(_previous);
      _forget(_active);
    });
    if (!moved) return;
    if (!calm(context)) _fade.forward(from: 0);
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

  double? _sentenceTop(int index) {
    final text = _shown;
    final view = _viewport.currentContext?.findRenderObject();
    if (text == null || text.sentences.isEmpty || view is! RenderBox || index >= text.sentences.length) return null;
    final sentence = text.sentences[math.max(0, index)];
    final paragraph = _paragraphKeys[sentence.paragraph].currentContext?.findRenderObject();
    if (paragraph is! RenderParagraph || !paragraph.attached || !paragraph.hasSize) return null;
    final boxes = paragraph.getBoxesForSelection(
      TextSelection(baseOffset: sentence.from, extentOffset: sentence.to),
      boxHeightStyle: ui.BoxHeightStyle.max,
    );
    final top = boxes.isEmpty ? 0.0 : boxes.map((b) => b.top).reduce(math.min);
    return paragraph.localToGlobal(Offset(0, top), ancestor: view).dy;
  }

  /// Glides the text so the spoken line sits about a third of the way down.
  void _scrollToVoice({bool animate = true}) {
    if (!_scroll.hasClients || !_following) return;
    final top = _sentenceTop(_active);
    final view = _viewport.currentContext?.findRenderObject();
    if (top == null || view is! RenderBox) return;
    final target = (_scroll.offset + top - view.size.height * 0.32).clamp(0.0, _scroll.position.maxScrollExtent);
    if ((target - _scroll.offset).abs() < 1) return;
    if (animate && !calm(context)) {
      unawaited(_scroll.animateTo(target, duration: const Duration(milliseconds: 450), curve: Curves.easeOutCubic));
    } else {
      _scroll.jumpTo(target);
    }
  }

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
    final offset = render.getPositionForOffset(local).offset;
    final paragraph = text.paragraphs[paragraphIndex];
    var chosen = -1;
    for (var i = paragraph.firstSentence; i < paragraph.firstSentence + paragraph.sentenceCount; i++) {
      if (offset >= text.sentences[i].from || chosen < 0) chosen = i;
    }
    if (chosen < 0) return;
    HapticFeedback.selectionClick();
    unawaited(_player.seekToSentence(chosen));
    _follow();
  }

  // --- the text -----------------------------------------------------------------------

  Widget _paragraph(TrackText text, int index) => _built[index] ??= _makeParagraph(text, index);

  Widget _makeParagraph(TrackText text, int index) {
    final paragraph = text.paragraphs[index];
    final first = paragraph.firstSentence;
    final last = first + paragraph.sentenceCount - 1;
    final heading = paragraph.heading;
    final style = heading
        ? sans(12, weight: FontWeight.w800, color: _comingInk, spacing: 12 * 0.14, height: 1.75)
        : serif(_size, color: _comingInk, height: 1.75);
    final key = _paragraphKeys[index];
    final active = _active;
    final previous = _previous;
    final word = _word;

    Widget build(double t) {
      final spans = <InlineSpan>[];
      final bands = <_Band>[];
      var cursor = 0;
      String cased(String s) => heading ? s.toUpperCase() : s;
      for (var i = first; i <= last; i++) {
        final s = text.sentences[i];
        if (s.from > cursor) spans.add(TextSpan(text: cased(paragraph.text.substring(cursor, s.from))));
        if (i == active) {
          final color = Color.lerp(_comingInk, heading ? Dn.violet : _spokenInk, t)!;
          bands.add(_Band(s.from, s.to, Dn.violetSoft.withValues(alpha: Dn.violetSoft.a * t)));
          if (word != null && word.from >= s.from && word.to <= s.to && !heading) {
            spans.add(
              TextSpan(
                text: paragraph.text.substring(s.from, word.from),
                style: TextStyle(color: color),
              ),
            );
            spans.add(
              TextSpan(
                text: paragraph.text.substring(word.from, word.to),
                style: const TextStyle(color: Colors.white, decoration: TextDecoration.underline, decorationColor: Dn.gold, decorationThickness: 2.2),
              ),
            );
            spans.add(
              TextSpan(
                text: paragraph.text.substring(word.to, s.to),
                style: TextStyle(color: color),
              ),
            );
          } else {
            spans.add(
              TextSpan(
                text: cased(paragraph.text.substring(s.from, s.to)),
                style: TextStyle(color: color),
              ),
            );
          }
        } else {
          final Color color;
          if (i == previous && i < active) {
            color = Color.lerp(_spokenInk, _readInk, t)!;
            if (t < 1) bands.add(_Band(s.from, s.to, Dn.violetSoft.withValues(alpha: Dn.violetSoft.a * (1 - t))));
          } else {
            color = i < active ? _readInk : _comingInk;
          }
          spans.add(
            TextSpan(
              text: cased(paragraph.text.substring(s.from, s.to)),
              style: TextStyle(color: color),
            ),
          );
        }
        cursor = s.to;
      }
      if (cursor < paragraph.text.length) spans.add(TextSpan(text: cased(paragraph.text.substring(cursor))));
      return CustomPaint(
        painter: bands.isEmpty ? null : _BandPainter(key, bands),
        child: Text.rich(
          TextSpan(children: spans),
          key: key,
          style: style,
        ),
      );
    }

    final changing = (active >= first && active <= last) || (previous >= first && previous <= last);
    final firstLine = text.sentences.isEmpty || first > last ? null : text.sentenceText(first);
    return Padding(
      padding: EdgeInsets.only(bottom: heading ? 6 : 14),
      child: Semantics(
        button: true,
        label: firstLine == null ? null : 'Play from here',
        onTapHint: 'play from this paragraph',
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapUp: (details) => _tapParagraph(index, details.localPosition),
          child: changing ? AnimatedBuilder(animation: _fade, builder: (_, _) => build(_fade.value)) : build(1),
        ),
      ),
    );
  }

  String? _noTextNote() {
    final track = _player.currentTrack;
    if (_player.textLoading) return null;
    if (track != null && !track.hasText) return 'This track was narrated before read-along existed, so it has no text to follow.';
    if (track != null && _shown == null) return 'The read-along text could not load. The audio still plays.';
    return null;
  }

  Widget _readAlong() {
    final text = _shown;
    if (text == null) {
      final note = _noTextNote();
      if (note == null) {
        return const Padding(
          padding: EdgeInsets.fromLTRB(14, 8, 14, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Skeleton(height: 16, widthFactor: 0.9),
              SizedBox(height: 12),
              Skeleton(height: 16, widthFactor: 0.76),
              SizedBox(height: 12),
              Skeleton(height: 16, widthFactor: 0.84),
            ],
          ),
        );
      }
      return Padding(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 0),
        child: Text(note, style: sans(13, color: Dn.text2, height: 1.5)),
      );
    }
    return NotificationListener<ScrollNotification>(
      onNotification: _onScroll,
      child: ListView(
        controller: _scroll,
        padding: const EdgeInsets.fromLTRB(14, 4, 14, 56),
        children: [for (var p = 0; p < text.paragraphs.length; p++) _paragraph(text, p)],
      ),
    );
  }

  // --- sheets -----------------------------------------------------------------------

  void _openChapters() {
    final tracks = _player.tracks;
    final current = _player.audio.currentIndex ?? 0;
    final seconds = tracks.fold<double>(0, (sum, t) => sum + t.seconds);
    final list = ScrollController(initialScrollOffset: math.max(0, (current - 3) * 58.0));
    final downloads = AppScope.of(context).downloads;
    final bookId = _player.book?.id ?? '';
    showDnSheet<void>(
      context,
      title: 'Chapters',
      subtitle: [plural(tracks.length, 'track'), 'about ${spokenLength(seconds)}', if (_player.voiceName != null) 'read by ${_player.voiceName}'].join(' · '),
      builder: (sheetContext) => ListenableBuilder(
        listenable: _player,
        builder: (context, _) => ListView.builder(
          controller: list,
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(8, 0, 8, 8),
          itemCount: tracks.length,
          itemBuilder: (_, i) {
            final track = tracks[i];
            final on = i == (_player.audio.currentIndex ?? 0);
            final playing = on && _player.isPlaying;
            final tag = on ? (playing ? 'Playing' : 'Paused') : (downloads.has(bookId, track.index) ? 'On this phone' : 'Narrated');
            return SheetRow(
              on: on,
              minHeight: 54,
              onTap: () {
                Navigator.of(sheetContext).pop();
                unawaited(_player.playTrack(i));
                _follow();
              },
              child: Row(
                children: [
                  SizedBox(
                    width: 28,
                    child: Text(
                      '${i + 1}'.padLeft(2, '0'),
                      style: sans(12, weight: FontWeight.w700, color: on ? Dn.violet : Dn.text3, tabular: true),
                    ),
                  ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          track.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: sans(14, weight: FontWeight.w700, color: on ? Dn.violet : Dn.text),
                        ),
                        Text(tag, style: sans(11, color: on ? Dn.violet : Dn.text3)),
                      ],
                    ),
                  ),
                  if (playing) ...[const EqBars(), const SizedBox(width: 10)],
                  Text(
                    clock(Duration(seconds: track.seconds.round())),
                    style: sans(12, color: Dn.text3, tabular: true),
                  ),
                ],
              ),
            );
          },
        ),
      ),
    ).whenComplete(list.dispose);
  }

  void _openSleep() {
    showDnSheet<void>(
      context,
      title: 'Sleep timer',
      subtitle: 'The voice stops by itself.',
      builder: (sheetContext) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
        children: [
          for (final (i, option) in SleepTimer.values.indexed)
            Rise(
              index: i,
              child: SheetRow(
                on: _player.sleep == option,
                onTap: () {
                  _player.setSleep(option);
                  Navigator.of(sheetContext).pop();
                  showToast(switch (option) {
                    SleepTimer.off => 'Sleep timer off',
                    SleepTimer.chapterEnd => 'Stops at the end of this chapter',
                    _ => 'Stops in ${option.minutes} minutes',
                  });
                },
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        option.label,
                        style: sans(15, weight: FontWeight.w700, color: _player.sleep == option ? Dn.violet : Dn.text),
                      ),
                    ),
                    if (_player.sleep == option) const BkIcon(BkIcons.check, size: 20, color: Dn.violet),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  void _openSpeeds() {
    showDnSheet<void>(
      context,
      title: 'Speed',
      builder: (sheetContext) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
        child: Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final s in _allSpeeds)
              SizedBox(
                width: (MediaQuery.sizeOf(sheetContext).width - 32 - 24) / 4,
                child: PillButton(
                  label: _speedLabel(s),
                  kind: (s - _player.audio.speed).abs() < 0.001 ? PillKind.violet : PillKind.ghost,
                  height: 48,
                  radius: 14,
                  onTap: () {
                    unawaited(_player.audio.setSpeed(s));
                    Navigator.of(sheetContext).pop();
                  },
                ),
              ),
          ],
        ),
      ),
    );
  }

  void _openTextSize() {
    showDnSheet<void>(
      context,
      title: 'Text size',
      builder: (sheetContext) => StatefulBuilder(
        builder: (sheetContext, refresh) {
          void change(int step) {
            final at = _sizes.indexOf(_size) + step;
            if (at < 0 || at >= _sizes.length) return;
            setState(() {
              _size = _sizes[at];
              _built.clear();
            });
            refresh(() {});
            unawaited(_savePrefs());
            _afterLayout(() => _scrollToVoice(animate: false));
          }

          final at = _sizes.indexOf(_size);
          return Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
            child: Row(
              children: [
                _SizeButton(label: 'Smaller text', size: 15, onTap: at > 0 ? () => change(-1) : null),
                const SizedBox(width: 12),
                Expanded(
                  child: Row(
                    children: [
                      for (final (i, _) in _sizes.indexed) ...[
                        if (i > 0) const SizedBox(width: 6),
                        Expanded(
                          child: AnimatedContainer(
                            duration: motion(context, 250),
                            height: 6,
                            decoration: BoxDecoration(color: i <= at ? Dn.violet : Dn.ink3, borderRadius: BorderRadius.circular(3)),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                _SizeButton(label: 'Larger text', size: 24, onTap: at < _sizes.length - 1 ? () => change(1) : null),
              ],
            ),
          );
        },
      ),
    );
  }

  // --- the screen --------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final book = _player.book;
    if (book == null) {
      return Scaffold(
        backgroundColor: Dn.ink0,
        body: SafeArea(
          child: Column(
            children: [
              Align(
                alignment: Alignment.centerLeft,
                child: RoundButton(BkIcons.down, label: 'Close player', onTap: () => Navigator.of(context).maybePop()),
              ),
              const Expanded(
                child: Center(child: EmptyNote('Nothing is playing', message: 'Open a book with an audiobook and press Listen.')),
              ),
            ],
          ),
        ),
      );
    }
    final audio = _player.audio;
    final track = _player.currentTrack;
    final playing = _player.isPlaying;
    final media = MediaQuery.of(context);
    final small = media.size.height < 700;
    final coverW = _expanded ? 56.0 : (small ? 120.0 : 156.0);
    return Scaffold(
      backgroundColor: Dn.ink0,
      body: Semantics(
        scopesRoute: true,
        explicitChildNodes: true,
        label: 'Player',
        child: Stack(
          children: [
            Positioned(
              top: -60,
              left: media.size.width / 2 - 210,
              width: 420,
              height: 440,
              child: CoverColor(
                url: book.coverUrl,
                seed: book.id,
                builder: (context, color) => Glow(color: color, opacity: 0.5, breathe: true),
              ),
            ),
            SafeArea(
              child: Column(
                children: [
                  _header(book),
                  AnimatedContainer(
                    duration: motion(context, 500),
                    curve: easeOut,
                    width: coverW,
                    height: coverW * 1.5,
                    child: FittedBox(child: BookCover.of(book, width: 156, radius: 12)),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 6),
                    child: Column(
                      children: [
                        Text(
                          track?.title ?? book.title,
                          textAlign: TextAlign.center,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: display(24, color: Dn.text, height: 1.15),
                        ),
                        const SizedBox(height: 4),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            if (playing) ...[const EqBars(bars: 4), const SizedBox(width: 8)],
                            Flexible(
                              child: Text(
                                [book.title, if (_player.voiceName != null) 'Read by ${_player.voiceName}'].join(' · '),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: sans(13, weight: FontWeight.w700, color: Dn.violet),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  Expanded(child: _panel()),
                  _Scrubber(
                    audio: audio,
                    fallback: Duration(milliseconds: ((track?.seconds ?? 0) * 1000).round()),
                    onSeek: () => _following ? null : _follow(),
                  ),
                  _controls(playing),
                  _chips(),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _header(Book book) => GestureDetector(
    onVerticalDragEnd: (details) {
      if ((details.primaryVelocity ?? 0) > 300) Navigator.of(context).maybePop();
    },
    child: SizedBox(
      height: 60,
      child: Row(
        children: [
          const SizedBox(width: 8),
          RoundButton(BkIcons.down, label: 'Close player', color: Dn.text, background: const Color(0x99121422), onTap: () => Navigator.of(context).maybePop()),
          Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                ExcludeSemantics(
                  child: Container(
                    width: 38,
                    height: 4,
                    margin: const EdgeInsets.only(bottom: 8),
                    decoration: BoxDecoration(color: const Color(0x4DF4EFE6), borderRadius: BorderRadius.circular(4)),
                  ),
                ),
                Eyebrow('Now playing · ${book.title}', color: Dn.text2),
              ],
            ),
          ),
          const SizedBox(width: 56),
        ],
      ),
    ),
  );

  Widget _panel() => Container(
    margin: const EdgeInsets.fromLTRB(16, 8, 16, 0),
    decoration: BoxDecoration(
      color: const Color(0xDB121422),
      borderRadius: BorderRadius.circular(20),
      border: Border.all(color: Dn.line),
    ),
    clipBehavior: Clip.antiAlias,
    child: Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 2, 2, 0),
          child: Row(
            children: [
              const Expanded(child: Eyebrow('Read along', color: Dn.violet)),
              Press(
                onTap: _openTextSize,
                label: 'Text size',
                tooltip: 'Text size',
                excludeChildSemantics: true,
                radius: 12,
                child: SizedBox(
                  width: 48,
                  height: 44,
                  child: Center(
                    child: Text(
                      'Aa',
                      style: serif(18, weight: FontWeight.w500, color: Dn.text2),
                    ),
                  ),
                ),
              ),
              Semantics(
                toggled: _expanded,
                child: Press(
                  onTap: () {
                    setState(() => _expanded = !_expanded);
                    unawaited(_savePrefs());
                    Future.delayed(motion(context, 520), () => _afterLayout(() => _scrollToVoice(animate: false)));
                  },
                  label: _expanded ? 'Show the cover again' : 'Expand the text',
                  tooltip: _expanded ? 'Show the cover again' : 'Expand the text',
                  excludeChildSemantics: true,
                  radius: 12,
                  child: SizedBox(
                    width: 48,
                    height: 44,
                    child: Center(
                      child: AnimatedRotation(
                        turns: _expanded ? 0.5 : 0,
                        duration: motion(context, 400),
                        curve: easeOut,
                        child: const BkIcon(BkIcons.up, size: 20, color: Dn.text2),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: Stack(
            key: _viewport,
            children: [
              Positioned.fill(child: _readAlong()),
              if (_shown != null && !_following)
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: 12,
                  child: Center(
                    child: Rise(
                      offset: 10,
                      child: PillButton(
                        label: 'Back to the voice',
                        icon: _voiceBelow ? BkIcons.arrowDown : BkIcons.arrowUp,
                        kind: PillKind.violet,
                        height: 44,
                        expand: false,
                        onTap: _follow,
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    ),
  );

  Widget _controls(bool playing) => SizedBox(
    height: 112,
    child: Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        RoundButton(
          BkIcons.back15,
          label: 'Back 15 seconds',
          size: 56,
          iconSize: 34,
          color: Dn.text,
          onTap: () {
            unawaited(_player.skip(const Duration(seconds: -15)));
            _follow();
          },
        ),
        const SizedBox(width: 30),
        Press(
          onTap: _player.toggle,
          label: playing ? 'Pause' : 'Play',
          excludeChildSemantics: true,
          radius: 38,
          child: PlayRings(
            playing: playing,
            size: 76,
            child: Container(
              width: 76,
              height: 76,
              decoration: const BoxDecoration(
                color: Dn.violet,
                shape: BoxShape.circle,
                boxShadow: [BoxShadow(color: Color(0xBFA99BFF), blurRadius: 40, spreadRadius: -10, offset: Offset(0, 16))],
              ),
              alignment: Alignment.center,
              child: AnimatedSwitcher(
                duration: motion(context, 200),
                transitionBuilder: (child, a) => ScaleTransition(scale: a, child: child),
                child: BkIcon(playing ? BkIcons.pause : BkIcons.play, key: ValueKey(playing), size: 32, color: Dn.ink0),
              ),
            ),
          ),
        ),
        const SizedBox(width: 30),
        RoundButton(
          BkIcons.fwd30,
          label: 'Forward 30 seconds',
          size: 56,
          iconSize: 34,
          color: Dn.text,
          onTap: () {
            unawaited(_player.skip(const Duration(seconds: 30)));
            _follow();
          },
        ),
      ],
    ),
  );

  Widget _chips() {
    final sleep = _player.sleep;
    Widget chip({
      required String label,
      required String semantic,
      BkIcons? icon,
      required VoidCallback onTap,
      VoidCallback? onLongPress,
      bool on = false,
      int flex = 10,
    }) => Expanded(
      flex: flex,
      child: Press(
        onTap: onTap,
        onLongPress: onLongPress,
        label: semantic,
        excludeChildSemantics: true,
        radius: 999,
        child: AnimatedContainer(
          duration: motion(context, 250),
          height: 48,
          decoration: BoxDecoration(
            color: on ? Dn.violetSoft : Dn.ink2,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: Dn.line),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              if (icon != null) ...[BkIcon(icon, size: 17, color: on ? Dn.violet : Dn.text), const SizedBox(width: 6)],
              Flexible(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: sans(13, weight: FontWeight.w800, color: on ? Dn.violet : Dn.text),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      child: StreamBuilder<double>(
        stream: _player.audio.speedStream,
        builder: (context, snapshot) {
          final speed = snapshot.data ?? _player.audio.speed;
          return Row(
            children: [
              chip(
                label: _speedLabel(speed),
                semantic: 'Playback speed ${_speedLabel(speed)}. Tap for the next speed, hold for all of them',
                onTap: () {
                  final at = _quickSpeeds.indexWhere((s) => (s - speed).abs() < 0.001);
                  unawaited(_player.audio.setSpeed(_quickSpeeds[(at + 1) % _quickSpeeds.length]));
                },
                onLongPress: _openSpeeds,
              ),
              const SizedBox(width: 8),
              chip(
                label: sleep == SleepTimer.off ? 'Sleep' : (sleep == SleepTimer.chapterEnd ? 'Chapter end' : sleep.short),
                semantic: sleep == SleepTimer.off ? 'Sleep timer' : 'Sleep timer: ${sleep.label}',
                icon: BkIcons.moon,
                on: sleep != SleepTimer.off,
                onTap: _openSleep,
                flex: 13,
              ),
              const SizedBox(width: 8),
              chip(label: 'Chapters', semantic: 'Chapters', icon: BkIcons.list, onTap: _openChapters, flex: 13),
            ],
          );
        },
      ),
    );
  }
}

class _SizeButton extends StatelessWidget {
  const _SizeButton({required this.label, required this.size, required this.onTap});
  final String label;
  final double size;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Press(
    onTap: onTap,
    label: label,
    excludeChildSemantics: true,
    radius: 14,
    child: Container(
      width: 56,
      height: 48,
      decoration: BoxDecoration(color: Dn.ink2, borderRadius: BorderRadius.circular(14)),
      alignment: Alignment.center,
      child: Text('A', style: serif(size, color: onTap == null ? Dn.text3 : Dn.text, height: 1)),
    ),
  );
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

/// Paints the violet band behind the spoken sentence: one rounded band for each line it runs over.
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
      var shape = Path();
      for (final line in lines) {
        shape = Path.combine(
          PathOperation.union,
          shape,
          Path()..addRRect(RRect.fromRectAndRadius(line.inflate(3).deflateVertical(2), const Radius.circular(6))),
        );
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

extension on Rect {
  Rect deflateVertical(double by) => Rect.fromLTRB(left, top + by, right, bottom - by);
}

/// The chapter's bar, which can be dragged, with the time gone and the time left under it.
class _Scrubber extends StatefulWidget {
  const _Scrubber({required this.audio, required this.fallback, required this.onSeek});
  final AudioPlayer audio;
  final Duration fallback;
  final VoidCallback onSeek;

  @override
  State<_Scrubber> createState() => _ScrubberState();
}

class _ScrubberState extends State<_Scrubber> {
  double? _dragged;

  @override
  Widget build(BuildContext context) {
    final audio = widget.audio;
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
      child: StreamBuilder<Duration>(
        stream: audio.positionStream,
        builder: (context, snapshot) {
          final total = audio.duration ?? widget.fallback;
          final max = math.max(1.0, total.inMilliseconds.toDouble());
          final played = (snapshot.data ?? audio.position).inMilliseconds.toDouble().clamp(0.0, max);
          final shown = Duration(milliseconds: (_dragged ?? played).round());
          final small = sans(12, weight: FontWeight.w600, color: Dn.text3, tabular: true);
          return Column(
            children: [
              SliderTheme(
                data: const SliderThemeData(
                  trackHeight: 4,
                  activeTrackColor: Dn.violet,
                  inactiveTrackColor: Dn.ink3,
                  thumbColor: Dn.text,
                  overlayColor: Color(0x40A99BFF),
                  thumbShape: RoundSliderThumbShape(enabledThumbRadius: 9, elevation: 0, pressedElevation: 0),
                  overlayShape: RoundSliderOverlayShape(overlayRadius: 18),
                ),
                child: Slider(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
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
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Row(
                  children: [
                    Text(clock(shown), style: small),
                    const Spacer(),
                    Text('−${clock(total > shown ? total - shown : Duration.zero)}', style: small),
                  ],
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}
