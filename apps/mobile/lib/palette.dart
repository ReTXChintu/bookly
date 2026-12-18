import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

/// Each book's glow colour, taken from its cover: the picture is shrunk to a few hundred pixels,
/// and the most present lively colour wins (a plain average when the cover has no colour to speak of).
/// Remembered for the life of the app, so a cover is only looked at once.
abstract final class CoverColors {
  static final Map<String, Color> _known = {};
  static final Map<String, Future<Color?>> _working = {};

  /// The colour already worked out for [url], if any.
  static Color? known(String? url) => url == null ? null : _known[url];

  static Future<Color?> of(String? url) {
    if (url == null || url.isEmpty) return Future.value(null);
    final known = _known[url];
    if (known != null) return Future.value(known);
    return _working[url] ??= _extract(url).then((color) {
      _working.remove(url);
      if (color != null) _known[url] = color;
      return color;
    });
  }

  static Future<Color?> _extract(String url) async {
    try {
      final provider = ResizeImage(NetworkImage(url), width: 20, height: 30, policy: ResizeImagePolicy.exact);
      final stream = provider.resolve(ImageConfiguration.empty);
      final done = Completer<ui.Image>();
      late final ImageStreamListener listener;
      listener = ImageStreamListener(
        (info, _) {
          if (!done.isCompleted) done.complete(info.image.clone());
          info.dispose();
        },
        onError: (error, _) {
          if (!done.isCompleted) done.completeError(error);
        },
      );
      stream.addListener(listener);
      final image = await done.future.timeout(const Duration(seconds: 15)).whenComplete(() => stream.removeListener(listener));
      final data = await image.toByteData(format: ui.ImageByteFormat.rawRgba);
      image.dispose();
      if (data == null) return null;
      return _pick(data);
    } catch (_) {
      return null;
    }
  }

  /// Buckets the pixels by hue (12 buckets, plus one for greys), scores each by how lively and
  /// present its colours are, and returns the average colour of the best bucket, made bright enough to glow on the night ground.
  static Color _pick(ByteData data) {
    final bytes = data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
    final sums = List.generate(13, (_) => [0.0, 0.0, 0.0, 0.0, 0.0]); // r, g, b, count, score
    for (var i = 0; i + 3 < bytes.length; i += 4) {
      if (bytes[i + 3] < 128) continue;
      final color = Color.fromARGB(255, bytes[i], bytes[i + 1], bytes[i + 2]);
      final hsv = HSVColor.fromColor(color);
      final grey = hsv.saturation < 0.18 || hsv.value < 0.12;
      final bucket = grey ? 12 : (hsv.hue / 30).floor() % 12;
      final s = sums[bucket];
      s[0] += bytes[i];
      s[1] += bytes[i + 1];
      s[2] += bytes[i + 2];
      s[3] += 1;
      s[4] += grey ? 0.25 : (0.35 + hsv.saturation) * (0.4 + hsv.value);
    }
    var best = 12;
    for (var b = 0; b < 12; b++) {
      if (sums[b][4] > sums[best][4]) best = b;
    }
    final s = sums[best][3] > 0 ? sums[best] : sums[12];
    final n = s[3] == 0 ? 1.0 : s[3];
    final average = Color.fromARGB(255, (s[0] / n).round(), (s[1] / n).round(), (s[2] / n).round());
    return glowable(average);
  }

  /// Lifts a dark cover colour so its glow still shows on ink-0, without washing it out.
  static Color glowable(Color color) {
    final hsl = HSLColor.fromColor(color);
    final lightness = hsl.lightness.clamp(0.38, 0.72);
    final saturation = hsl.saturation < 0.1 ? hsl.saturation : (hsl.saturation * 1.1).clamp(0.0, 0.85);
    return hsl.withLightness(lightness).withSaturation(saturation).toColor();
  }

  /// A steady colour for a book with no cover picture, from its id.
  static Color fallback(String seed) {
    const tones = [Color(0xFFE5C897), Color(0xFF51B1D1), Color(0xFFEA6C2E), Color(0xFF8B7BD8), Color(0xFF5FB89A), Color(0xFFD9785B), Color(0xFF6C8FD6)];
    return tones[seed.codeUnits.fold<int>(0, (sum, unit) => sum + unit) % tones.length];
  }
}

/// Builds with the glow colour of [url]'s cover, easing to it once it is known.
class CoverColor extends StatefulWidget {
  const CoverColor({super.key, required this.url, required this.seed, required this.builder});
  final String? url;

  /// For the fallback colour of a book without a cover.
  final String seed;
  final Widget Function(BuildContext context, Color color) builder;

  @override
  State<CoverColor> createState() => _CoverColorState();
}

class _CoverColorState extends State<CoverColor> {
  Color? _color;

  @override
  void initState() {
    super.initState();
    _resolve();
  }

  @override
  void didUpdateWidget(CoverColor old) {
    super.didUpdateWidget(old);
    if (old.url != widget.url) _resolve();
  }

  void _resolve() {
    _color = CoverColors.known(widget.url);
    if (_color != null || widget.url == null) return;
    final url = widget.url;
    CoverColors.of(url).then((color) {
      if (mounted && color != null && widget.url == url) setState(() => _color = color);
    });
  }

  @override
  Widget build(BuildContext context) => widget.builder(context, _color ?? (widget.url == null ? CoverColors.fallback(widget.seed) : const Color(0xFF6B6690)));
}
