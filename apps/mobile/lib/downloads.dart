import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

import 'api.dart';

/// Audio tracks saved on the phone for listening without a connection.
///
/// Each book gets a folder holding its tracks and a copy of the book's details,
/// so the Downloads screen and the player work with the server unreachable.
class Downloads extends ChangeNotifier {
  late Directory _root;

  /// Book id -> fraction downloaded, for books being downloaded right now.
  final Map<String, double> inProgress = {};
  final Map<String, http.Client> _clients = {};
  final Set<String> _cancelled = {};

  Future<void> load() async {
    final docs = await getApplicationDocumentsDirectory();
    _root = Directory('${docs.path}/audio');
    await _root.create(recursive: true);
  }

  Directory _dir(String bookId) => Directory('${_root.path}/$bookId');
  File trackFile(String bookId, int index) => File('${_dir(bookId).path}/track-$index.m4a');
  File textFile(String bookId, int index) => File('${_dir(bookId).path}/track-$index.json');
  File _detailFile(String bookId) => File('${_dir(bookId).path}/book.json');

  bool has(String bookId, int index) => trackFile(bookId, index).existsSync();

  int count(String bookId, List<Track> tracks) => tracks.where((t) => has(bookId, t.index)).length;

  /// Remove tracks on the phone that have since been narrated again on the server
  /// (another voice, say), so the old audio is not played or mixed with the new.
  /// [detail] must be fresh from the server.
  Future<void> dropStale(BookDetail detail) async {
    final bookId = detail.book.id;
    final file = _detailFile(bookId);
    if (!file.existsSync()) return;
    var saved = <int, int>{};
    try {
      final old = BookDetail.fromJson(jsonDecode(file.readAsStringSync()) as Map<String, dynamic>);
      saved = {for (final t in old.tracks) t.index: t.version};
    } catch (_) {
      // Unreadable details: treat every track as out of date.
    }
    var removed = false;
    for (final track in detail.tracks) {
      if (!has(bookId, track.index) || saved[track.index] == track.version) continue;
      await trackFile(bookId, track.index).delete();
      if (textFile(bookId, track.index).existsSync()) await textFile(bookId, track.index).delete();
      removed = true;
    }
    if (removed) notifyListeners();
  }

  /// Download every track the book has that is not on the phone yet, with its text.
  /// Returns quietly if [cancel] stops it; the tracks already saved are kept.
  Future<void> downloadBook(Api api, BookDetail detail) async {
    final bookId = detail.book.id;
    if (inProgress.containsKey(bookId)) return;
    inProgress[bookId] = 0;
    _cancelled.remove(bookId);
    notifyListeners();
    final client = http.Client();
    _clients[bookId] = client;
    try {
      await _dir(bookId).create(recursive: true);
      await dropStale(detail);
      await _detailFile(bookId).writeAsString(jsonEncode(detail.raw));
      final missing = detail.tracks.where((t) => !has(bookId, t.index)).toList();
      for (var i = 0; i < missing.length; i++) {
        if (_cancelled.contains(bookId)) break;
        final track = missing[i];
        // The text first: read-along then works for every track that is on the phone.
        if (track.hasText) await textFile(bookId, track.index).writeAsString(await api.trackTextJson(bookId, track));
        final target = trackFile(bookId, track.index);
        // Written under another name first, so a half-finished file is never taken for a track.
        final partial = File('${target.path}.part');
        final response = await client.send(http.Request('GET', api.audioUri(bookId, track.index, version: track.version)));
        if (response.statusCode != 200) throw ApiException('Download failed (${response.statusCode}).', status: response.statusCode);
        final total = response.contentLength ?? 0;
        var received = 0;
        final sink = partial.openWrite();
        try {
          await for (final chunk in response.stream) {
            sink.add(chunk);
            received += chunk.length;
            if (total > 0) {
              // Report in steps of a hundredth of the book, not on every chunk.
              final now = (i + received / total) / missing.length;
              if (now - (inProgress[bookId] ?? 0) >= 0.01) {
                inProgress[bookId] = now;
                notifyListeners();
              }
            }
          }
        } finally {
          await sink.close();
        }
        await partial.rename(target.path);
        inProgress[bookId] = (i + 1) / missing.length;
        notifyListeners();
      }
    } catch (_) {
      // Stopped by the reader: closing the connection ends the transfer with an error, which is not a failure.
      if (!_cancelled.contains(bookId)) rethrow;
    } finally {
      client.close();
      _clients.remove(bookId);
      inProgress.remove(bookId);
      final dir = _dir(bookId);
      if (dir.existsSync()) {
        for (final file in dir.listSync().whereType<File>().where((f) => f.path.endsWith('.part'))) {
          file.deleteSync();
        }
      }
      if (_cancelled.remove(bookId) && detail.tracks.every((t) => !has(bookId, t.index))) await removeBook(bookId);
      notifyListeners();
    }
  }

  /// Stop a download that is running. What has fully arrived stays on the phone.
  void cancel(String bookId) {
    if (!inProgress.containsKey(bookId)) return;
    _cancelled.add(bookId);
    _clients[bookId]?.close();
  }

  /// How much room a book's audio and text take on the phone, in bytes.
  int bytes(String bookId) {
    final dir = _dir(bookId);
    if (!dir.existsSync()) return 0;
    var total = 0;
    for (final file in dir.listSync().whereType<File>()) {
      if (!file.path.endsWith('.part')) total += file.lengthSync();
    }
    return total;
  }

  Future<void> removeBook(String bookId) async {
    if (_dir(bookId).existsSync()) await _dir(bookId).delete(recursive: true);
    notifyListeners();
  }

  /// Books with at least one track on the phone, and books being downloaded, from their saved details.
  List<BookDetail> downloaded() {
    final books = <BookDetail>[];
    for (final entry in _root.listSync().whereType<Directory>()) {
      final bookId = entry.uri.pathSegments.where((s) => s.isNotEmpty).last;
      final file = _detailFile(bookId);
      if (!file.existsSync()) continue;
      try {
        final detail = BookDetail.fromJson(jsonDecode(file.readAsStringSync()) as Map<String, dynamic>);
        if (count(bookId, detail.tracks) > 0 || inProgress.containsKey(bookId)) books.add(detail);
      } catch (_) {
        // A damaged details file: skip the book; its tracks can be downloaded again.
      }
    }
    books.sort((a, b) => a.book.title.toLowerCase().compareTo(b.book.title.toLowerCase()));
    return books;
  }
}
