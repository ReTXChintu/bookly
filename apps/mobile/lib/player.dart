import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:just_audio/just_audio.dart';
import 'package:just_audio_background/just_audio_background.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'downloads.dart';

/// The one audio player in the app, and the book loaded into it.
class BookPlayer extends ChangeNotifier {
  BookPlayer(this.downloads) {
    // Remember the position when playback pauses or stops, not only on the timer.
    audio.playingStream.listen((playing) {
      if (!playing) unawaited(savePosition());
      notifyListeners();
    });
    // The player repeats the index with every playback event (a seek, more audio buffered), so only
    // a change of chapter gets through: otherwise "end of this chapter" would stop at the first seek.
    // Reaching the end of the book is not "playing", though the player still says so.
    audio.processingStateStream.distinct().listen((_) => notifyListeners());
    audio.currentIndexStream.distinct().listen((_) {
      if (_pickedByHand) {
        // The listener chose this chapter: "end of this chapter" now means the end of this one.
        _pickedByHand = false;
      } else if (_stopAtChapterEnd) {
        // The chapter that was playing has finished: stop at the top of the next one.
        _stopAtChapterEnd = false;
        sleep = SleepTimer.off;
        unawaited(audio.pause());
      }
      unawaited(_loadText());
      notifyListeners();
    });
    _timer = Timer.periodic(const Duration(seconds: 10), (_) {
      if (audio.playing) unawaited(savePosition());
    });
  }

  final Downloads downloads;
  final AudioPlayer audio = AudioPlayer();
  late final Timer _timer;

  Api? _api;
  Book? book;
  List<Track> tracks = [];

  /// The narrator's name ("Heart"), when the voice has one.
  String? voiceName;

  /// The text and timings of the track that is playing; null while loading or when it has none.
  TrackText? text;
  bool textLoading = false;
  final Map<String, TrackText> _texts = {};

  SleepTimer sleep = SleepTimer.off;
  Timer? _sleepTimer;
  bool _stopAtChapterEnd = false;
  bool _pickedByHand = false;

  /// Playing, and not stopped at the end of the book.
  bool get isPlaying => audio.playing && audio.processingState != ProcessingState.completed;

  /// Play, or pause; at the end of the book, play starts the last chapter again.
  Future<void> toggle() async {
    if (isPlaying) return audio.pause();
    if (audio.processingState == ProcessingState.completed) await audio.seek(Duration.zero);
    unawaited(audio.play());
  }

  Track? get currentTrack {
    final i = audio.currentIndex;
    return i == null || i >= tracks.length ? null : tracks[i];
  }

  /// Load a book and move to where listening stopped. Does nothing if it is already loaded.
  ///
  /// With [downloadedOnly], only tracks saved on the phone are offered, so the
  /// book plays through without a connection.
  Future<void> open(BookDetail detail, Api? api, {bool downloadedOnly = false}) async {
    _api = api ?? _api;
    final bookId = detail.book.id;
    final playable = detail.tracks.where((t) => downloads.has(bookId, t.index) || (!downloadedOnly && api != null)).toList();
    if (playable.isEmpty) throw ApiException('No tracks of this book are on this phone.');
    voiceName = detail.audio.voiceName;
    final same =
        book?.id == bookId &&
        tracks.length == playable.length &&
        [for (var i = 0; i < tracks.length; i++) tracks[i].version == playable[i].version].every((same) => same);
    if (same) return;
    await savePosition();
    _texts.clear();

    final sources = [for (final track in playable) _source(bookId, track, detail.book, api)];

    final start = await _startPoint(detail);
    var initialIndex = playable.indexWhere((t) => t.index == start?.track);
    final resume = initialIndex >= 0;
    if (!resume) initialIndex = 0;

    book = detail.book;
    tracks = playable;
    // "End of this chapter" was about the book that was playing: it does not carry over to this one.
    if (_stopAtChapterEnd) {
      _stopAtChapterEnd = false;
      sleep = SleepTimer.off;
    }
    await audio.setAudioSources(
      sources,
      initialIndex: initialIndex,
      initialPosition: resume ? Duration(milliseconds: (start!.position * 1000).round()) : Duration.zero,
    );
    await _loadText();
    notifyListeners();
  }

  /// Fetch the text of the current track: from the phone if it was downloaded, else from the server.
  Future<void> _loadText() async {
    final track = currentTrack;
    final current = book;
    if (track == null || current == null) return;
    final key = _textKey(current, track);
    if (!_texts.containsKey(key)) {
      text = null;
      textLoading = track.hasText;
      notifyListeners();
      if (!track.hasText) return;
      await _fetchText(current, track);
    }
    // The listener may have moved on to another track while this one loaded.
    if (currentTrack?.index != track.index || book?.id != current.id) return;
    text = _texts[key];
    textLoading = false;
    notifyListeners();
    // Have the next chapter's page ready, so the text does not blink away when the voice reaches it.
    final next = tracks.indexOf(track) + 1;
    if (next > 0 && next < tracks.length && tracks[next].hasText) unawaited(_fetchText(current, tracks[next]));
  }

  String _textKey(Book book, Track track) => '${book.id}/${track.index}/${track.version}';

  /// Reads one track's text into [_texts]. Leaves it out when it cannot be had.
  Future<void> _fetchText(Book book, Track track) async {
    final key = _textKey(book, track);
    if (_texts.containsKey(key)) return;
    try {
      final file = downloads.textFile(book.id, track.index);
      final json = file.existsSync() ? await file.readAsString() : await _api!.trackTextJson(book.id, track);
      _texts[key] = TrackText.fromJson(jsonDecode(json) as Map<String, dynamic>);
    } catch (_) {
      // Offline without a downloaded copy: the audio still plays.
    }
  }

  AudioSource _source(String bookId, Track track, Book book, Api? api) {
    final tag = MediaItem(
      id: '$bookId/${track.index}',
      album: book.title,
      title: track.title,
      artist: book.authorLine,
      artUri: book.coverUrl == null ? null : Uri.parse(book.coverUrl!),
    );
    return downloads.has(bookId, track.index)
        ? AudioSource.file(downloads.trackFile(bookId, track.index).path, tag: tag)
        : AudioSource.uri(api!.audioUri(bookId, track.index, version: track.version), tag: tag);
  }

  /// The newer of the position kept on this phone and the one the server knows.
  Future<StartPoint?> _startPoint(BookDetail detail) async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getStringList('position:${detail.book.id}');
    final local = saved == null || saved.length != 3 ? null : StartPoint(int.parse(saved[0]), double.parse(saved[1]), DateTime.parse(saved[2]));
    final remote = detail.start;
    if (local == null) return remote;
    if (remote == null) return local;
    return remote.updatedAt.isAfter(local.updatedAt) ? remote : local;
  }

  /// Saved on the phone always, and on the server when it can be reached.
  Future<void> savePosition() async {
    final track = currentTrack;
    final current = book;
    if (track == null || current == null) return;
    final seconds = audio.position.inMilliseconds / 1000;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList('position:${current.id}', ['${track.index}', '$seconds', DateTime.now().toUtc().toIso8601String()]);
    try {
      await _api?.saveListening(current.id, track.index, seconds);
    } on ApiException {
      // Offline: the phone's copy is sent the next time a save gets through.
    }
  }

  /// Back 15 s and forward 30 s land on the start of the sentence at the new time,
  /// and always move by at least one sentence.
  Future<void> skip(Duration by) async {
    final total = audio.duration;
    final from = audio.position;
    var target = from + by;
    if (target < Duration.zero) target = Duration.zero;
    if (total != null && target > total) target = total;
    final words = text;
    if (words != null && words.sentences.isNotEmpty && (total == null || target < total)) {
      final now = words.sentenceAt(from.inMilliseconds / 1000);
      var at = words.sentenceAt(target.inMilliseconds / 1000);
      if (at == now && now >= 0) at = (now + (by.isNegative ? -1 : 1)).clamp(0, words.sentences.length - 1);
      if (at >= 0) target = Duration(milliseconds: (words.sentences[at].start * 1000).round());
    }
    await audio.seek(target);
    _keepPlace();
  }

  /// A move made while paused is remembered too; while playing, the timer and the next pause see to it.
  void _keepPlace() {
    if (!audio.playing) unawaited(savePosition());
  }

  Future<void> seekToSentence(int index) async {
    final words = text;
    if (words == null || index < 0 || index >= words.sentences.length) return;
    await audio.seek(Duration(milliseconds: (words.sentences[index].start * 1000).round()));
    _keepPlace();
  }

  void setSleep(SleepTimer choice) {
    sleep = choice;
    _sleepTimer?.cancel();
    _stopAtChapterEnd = choice == SleepTimer.chapterEnd;
    if (choice.minutes > 0) {
      _sleepTimer = Timer(Duration(minutes: choice.minutes), () {
        sleep = SleepTimer.off;
        unawaited(audio.pause());
        notifyListeners();
      });
    }
    notifyListeners();
  }

  Future<void> playTrack(int listIndex) async {
    _pickedByHand = listIndex != audio.currentIndex;
    await audio.seek(Duration.zero, index: listIndex);
    unawaited(audio.play());
  }

  @override
  void dispose() {
    _sleepTimer?.cancel();
    _timer.cancel();
    audio.dispose();
    super.dispose();
  }
}

enum SleepTimer {
  off('Off', 'Sleep', 0),
  m15('15 minutes', '15 min', 15),
  m30('30 minutes', '30 min', 30),
  m45('45 minutes', '45 min', 45),
  m60('60 minutes', '60 min', 60),
  chapterEnd('End of this chapter', 'Ch. end', 0);

  const SleepTimer(this.label, this.short, this.minutes);
  final String label;

  /// Fits under the moon on the player.
  final String short;
  final int minutes;
}
