import 'dart:math' as math;

import 'package:flutter/material.dart';

/// Bookly's own icons, drawn from the Desert Night design's SVG paths: a 24 px grid,
/// 1.8 px strokes with round ends and joins.
enum BkIcons {
  home,
  search,
  library,
  me,
  logo,
  star,
  starOutline,
  play,
  pause,
  back,
  forward,
  down,
  up,
  thumbUp,
  thumbDown,
  x,
  sparkle,
  sparkles,
  refresh,
  headphones,
  openBook,
  bookmark,
  check,
  plus,
  download,
  update,
  moon,
  list,
  back15,
  fwd30,
  server,
  signOut,
  eye,
  eyeOff,
  trash,
  more,
  mic,
  settings,
  arrowDown,
  arrowUp,
  playBooks,
  external,
}

/// One stroke or filled shape of an icon.
class _Shape {
  _Shape.path(String d, {this.fill = false, this.stroke}) : path = _parse(d);
  _Shape.circle(double cx, double cy, double r) : path = (Path()..addOval(Rect.fromCircle(center: Offset(cx, cy), radius: r))), fill = false, stroke = null;

  final Path path;
  final bool fill;

  /// Stroke width when it is not the usual 1.8.
  final double? stroke;
}

class _Glyph {
  _Glyph(this.shapes, {this.label, this.turned = false});
  final List<_Shape> shapes;

  /// The number drawn inside the skip arrows.
  final String? label;

  /// Drawn upside down (thumbs down is thumbs up turned over).
  final bool turned;
}

const _star = 'M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z';
const _eye = 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z';
const _thumb = 'M7 10.5v10M7 10.5H4.5A1.5 1.5 0 0 0 3 12v7a1.5 1.5 0 0 0 1.5 1.5H17a2 2 0 0 0 2-1.6l1.4-7A2 2 0 0 0 18.4 9.5H14V5.5A2.5 2.5 0 0 0 11.5 3z';
const _spark = 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z';

final Map<BkIcons, _Glyph> _glyphs = {};

_Glyph _glyph(BkIcons icon) => _glyphs[icon] ??= switch (icon) {
  BkIcons.home => _Glyph([_Shape.path('M3.5 10.5 12 3.5l8.5 7V19a1.5 1.5 0 0 1-1.5 1.5h-4v-6h-6v6H5A1.5 1.5 0 0 1 3.5 19z')]),
  BkIcons.search => _Glyph([_Shape.path('M11 4a7 7 0 1 1 0 14a7 7 0 1 1 0-14zM20 20l-3.6-3.6')]),
  BkIcons.library => _Glyph([_Shape.path('M5 4h3.5v16H5zM10.5 4H14v16h-3.5zM16 5.2l3.2-.8 3 14.6-3.2.8z')]),
  BkIcons.me => _Glyph([_Shape.path('M12 4a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM4.5 20.5a7.5 7.5 0 0 1 15 0')]),
  BkIcons.logo => _Glyph([
    _Shape.path('M5 4.5h9a4 4 0 0 1 4 4V20H8.5A3.5 3.5 0 0 1 5 16.5zM5 16.5A3.5 3.5 0 0 1 8.5 13H18'),
    _Shape.path('M8.9 8.3v2.2M11.5 6.6v3.9M14.1 7.6v2.9'),
  ]),
  BkIcons.star => _Glyph([_Shape.path(_star, fill: true)]),
  BkIcons.starOutline => _Glyph([_Shape.path(_star)]),
  BkIcons.play => _Glyph([_Shape.path('M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2z', fill: true)]),
  BkIcons.pause => _Glyph([_Shape.path('M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', fill: true)]),
  BkIcons.back => _Glyph([_Shape.path('m15 18-6-6 6-6')]),
  BkIcons.forward => _Glyph([_Shape.path('m9 6 6 6-6 6')]),
  BkIcons.down => _Glyph([_Shape.path('m6 9 6 6 6-6')]),
  BkIcons.up => _Glyph([_Shape.path('m6 15 6-6 6 6')]),
  BkIcons.thumbUp => _Glyph([_Shape.path(_thumb)]),
  BkIcons.thumbDown => _Glyph([_Shape.path(_thumb)], turned: true),
  BkIcons.x => _Glyph([_Shape.path('M17 7 7 17M7 7l10 10')]),
  BkIcons.sparkle => _Glyph([_Shape.path(_spark)]),
  BkIcons.sparkles => _Glyph([_Shape.path(_spark), _Shape.path('M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z')]),
  BkIcons.refresh => _Glyph([_Shape.path('M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4')]),
  BkIcons.headphones => _Glyph([_Shape.path('M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H5a1 1 0 0 1-1-1zM20 15h-3v5h2a1 1 0 0 0 1-1z')]),
  BkIcons.openBook => _Glyph([
    _Shape.path(
      'M3 5.5A1.5 1.5 0 0 1 4.5 4H9a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5H3zM21 5.5A1.5 1.5 0 0 0 19.5 4H15a3 3 0 0 0-3 3v13a2.5 2.5 0 0 1 2.5-2.5H21z',
    ),
  ]),
  BkIcons.bookmark => _Glyph([_Shape.path('M6 4h12v16l-6-4-6 4z')]),
  BkIcons.check => _Glyph([_Shape.path('m5 12.5 4.5 4.5L19 7.5')]),
  BkIcons.plus => _Glyph([_Shape.path('M12 5v14M5 12h14')]),
  BkIcons.download => _Glyph([_Shape.path('M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14')]),
  BkIcons.update => _Glyph([_Shape.path('M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18zM12 16V8M8.5 11.5 12 8l3.5 3.5')]),
  BkIcons.moon => _Glyph([_Shape.path('M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z')]),
  BkIcons.list => _Glyph([_Shape.path('M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01')]),
  BkIcons.back15 => _Glyph([_Shape.path('M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5')], label: '15'),
  BkIcons.fwd30 => _Glyph([_Shape.path('M20 12a8 8 0 1 1-2.6-5.9L20 8.5M20 4v4.5h-4.5')], label: '30'),
  BkIcons.server => _Glyph([_Shape.path('M4 5h16v6H4zM4 13h16v6H4zM8 8h.01M8 16h.01')]),
  BkIcons.signOut => _Glyph([_Shape.path('M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10')]),
  BkIcons.eye => _Glyph([_Shape.path(_eye), _Shape.circle(12, 12, 3)]),
  BkIcons.eyeOff => _Glyph([_Shape.path(_eye), _Shape.circle(12, 12, 3), _Shape.path('M4 4l16 16')]),
  BkIcons.trash => _Glyph([_Shape.path('M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7')]),
  BkIcons.more => _Glyph([_Shape.path('M5 12h.01M12 12h.01M19 12h.01', stroke: 2.8)]),
  BkIcons.mic => _Glyph([_Shape.path('M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21')]),
  BkIcons.settings => _Glyph([_Shape.path('M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4')]),
  BkIcons.arrowDown => _Glyph([_Shape.path('M12 5v14M6 13l6 6 6-6')]),
  BkIcons.arrowUp => _Glyph([_Shape.path('M12 19V5M6 11l6-6 6 6')]),
  BkIcons.playBooks => _Glyph([_Shape.path('M9 7.5v9l7.5-4.5z', fill: true)]),
  BkIcons.external => _Glyph([_Shape.path('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5')]),
};

final _token = RegExp(r'[MmLlHhVvCcSsAaZz]|[-+]?(?:\d*\.\d+|\d+)');

/// Reads the subset of SVG path data the icons use: M L H V C S A Z, absolute and relative.
Path _parse(String d) {
  final path = Path();
  final tokens = _token.allMatches(d).map((m) => m[0]!).toList();
  var i = 0;
  var command = '';
  double x = 0, y = 0, startX = 0, startY = 0;
  // The second control point of the curve before, which S mirrors.
  double? controlX, controlY;
  double next() => double.parse(tokens[i++]);
  bool isCommand(String token) => token.length == 1 && token.toLowerCase() != token.toUpperCase();

  while (i < tokens.length) {
    if (isCommand(tokens[i])) command = tokens[i++];
    final relative = command == command.toLowerCase();
    final baseX = relative ? x : 0.0;
    final baseY = relative ? y : 0.0;
    var curved = false;
    switch (command.toUpperCase()) {
      case 'M':
        x = baseX + next();
        y = baseY + next();
        path.moveTo(x, y);
        startX = x;
        startY = y;
        // Further pairs after a move are lines.
        command = relative ? 'l' : 'L';
      case 'L':
        x = baseX + next();
        y = baseY + next();
        path.lineTo(x, y);
      case 'H':
        x = baseX + next();
        path.lineTo(x, y);
      case 'V':
        y = baseY + next();
        path.lineTo(x, y);
      case 'C':
        final x1 = baseX + next(), y1 = baseY + next();
        final x2 = baseX + next(), y2 = baseY + next();
        final endX = baseX + next(), endY = baseY + next();
        path.cubicTo(x1, y1, x2, y2, endX, endY);
        controlX = x2;
        controlY = y2;
        x = endX;
        y = endY;
        curved = true;
      case 'S':
        final x1 = controlX == null ? x : 2 * x - controlX;
        final y1 = controlY == null ? y : 2 * y - controlY;
        final x2 = baseX + next(), y2 = baseY + next();
        final endX = baseX + next(), endY = baseY + next();
        path.cubicTo(x1, y1, x2, y2, endX, endY);
        controlX = x2;
        controlY = y2;
        x = endX;
        y = endY;
        curved = true;
      case 'A':
        final rx = next(), ry = next(), rotation = next();
        final large = next() != 0, sweep = next() != 0;
        final endX = baseX + next(), endY = baseY + next();
        path.arcToPoint(Offset(endX, endY), radius: Radius.elliptical(rx, ry), rotation: rotation, largeArc: large, clockwise: sweep);
        x = endX;
        y = endY;
      case 'Z':
        path.close();
        x = startX;
        y = startY;
      default:
        i++; // not a command the icons use: skip it rather than loop
    }
    if (!curved) {
      controlX = null;
      controlY = null;
    }
  }
  return path;
}

class BkIcon extends StatelessWidget {
  const BkIcon(this.icon, {super.key, this.size = 24, this.color, this.fill, this.label});
  final BkIcons icon;
  final double size;

  /// Defaults to the surrounding icon colour.
  final Color? color;

  /// Fills the outline too, as on a pressed thumbs up.
  final Color? fill;

  /// What a screen reader says. Leave out when the icon sits next to its own text or in a labelled button.
  final String? label;

  @override
  Widget build(BuildContext context) {
    final paint = CustomPaint(
      size: Size.square(size),
      painter: _IconPainter(_glyph(icon), color ?? IconTheme.of(context).color ?? Theme.of(context).colorScheme.onSurface, fill),
    );
    return label == null ? ExcludeSemantics(child: paint) : Semantics(label: label, image: true, child: paint);
  }
}

class _IconPainter extends CustomPainter {
  _IconPainter(this.glyph, this.color, this.fill);
  final _Glyph glyph;
  final Color color;
  final Color? fill;

  @override
  void paint(Canvas canvas, Size size) {
    final scale = size.width / 24;
    canvas.save();
    canvas.scale(scale);
    if (glyph.turned) {
      canvas.translate(12, 12);
      canvas.rotate(math.pi);
      canvas.translate(-12, -12);
    }
    for (final shape in glyph.shapes) {
      final paint = Paint()
        ..color = color
        ..isAntiAlias = true;
      if (shape.fill) {
        paint.style = PaintingStyle.fill;
        canvas.drawPath(shape.path, paint);
        continue;
      }
      if (fill != null) {
        canvas.drawPath(
          shape.path,
          Paint()
            ..color = fill!
            ..style = PaintingStyle.fill
            ..isAntiAlias = true,
        );
      }
      paint
        ..style = PaintingStyle.stroke
        ..strokeWidth = shape.stroke ?? 1.8
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round;
      canvas.drawPath(shape.path, paint);
    }
    final label = glyph.label;
    if (label != null) {
      final text = TextPainter(
        text: TextSpan(
          text: label,
          style: TextStyle(
            fontFamily: 'Manrope',
            fontSize: 7,
            fontWeight: FontWeight.w800,
            fontVariations: const [FontVariation('wght', 800)],
            color: color,
            height: 1,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      final baseline = text.computeDistanceToActualBaseline(TextBaseline.alphabetic);
      text.paint(canvas, Offset(12 - text.width / 2, 15.2 - baseline));
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_IconPainter old) => old.glyph != glyph || old.color != color || old.fill != fill;
}
