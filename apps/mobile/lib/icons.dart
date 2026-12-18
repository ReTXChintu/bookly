import 'package:flutter/material.dart';

/// Bookly's own icons: a 24 px grid, 1.8 px strokes with round ends, as drawn in the design.
enum BkIcons {
  shelves,
  search,
  download,
  headphones,
  star,
  starOff,
  eye,
  eyeOff,
  back,
  down,
  more,
  trash,
  check,
  x,
  mic,
  play,
  pause,
  list,
  moon,
  back15,
  fwd30,
  arrowDown,
  arrowUp,
  signOut,
  playBooks,
  pages,
  settings,
  forward,
}

/// One stroke or filled shape of an icon.
class _Shape {
  _Shape.path(String d, {this.fill = false, this.stroke}) : path = _parse(d);
  _Shape.circle(double cx, double cy, double r) : path = (Path()..addOval(Rect.fromCircle(center: Offset(cx, cy), radius: r))), fill = false, stroke = null;
  _Shape.rect(double x, double y, double w, double h, double r)
    : path = (Path()..addRRect(RRect.fromRectAndRadius(Rect.fromLTWH(x, y, w, h), Radius.circular(r)))),
      fill = false,
      stroke = null;

  final Path path;
  final bool fill;

  /// Stroke width when it is not the usual 1.8.
  final double? stroke;
}

class _Glyph {
  _Glyph(this.shapes, {this.label});
  final List<_Shape> shapes;

  /// The number drawn inside the skip arrows.
  final String? label;
}

const _star = 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z';
const _eye = 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z';

final Map<BkIcons, _Glyph> _glyphs = {};

_Glyph _glyph(BkIcons icon) => _glyphs[icon] ??= switch (icon) {
  BkIcons.shelves => _Glyph([_Shape.path('M5 4v15M9.5 4v15M14 5.5l3.6 13.5M3 20h18')]),
  BkIcons.search => _Glyph([_Shape.circle(11, 11, 6.5), _Shape.path('M16 16l4.5 4.5')]),
  BkIcons.download => _Glyph([_Shape.path('M12 4v11M7 11l5 5 5-5M5 20h14')]),
  BkIcons.headphones => _Glyph([_Shape.path('M4 14v-2a8 8 0 0 1 16 0v2'), _Shape.rect(3, 14, 4, 6, 1.5), _Shape.rect(17, 14, 4, 6, 1.5)]),
  BkIcons.star => _Glyph([_Shape.path(_star, fill: true)]),
  BkIcons.starOff => _Glyph([_Shape.path(_star)]),
  BkIcons.eye => _Glyph([_Shape.path(_eye), _Shape.circle(12, 12, 3)]),
  BkIcons.eyeOff => _Glyph([_Shape.path(_eye), _Shape.circle(12, 12, 3), _Shape.path('M4 4l16 16')]),
  BkIcons.back => _Glyph([_Shape.path('M15 5l-7 7 7 7')]),
  BkIcons.down => _Glyph([_Shape.path('M6 9l6 6 6-6')]),
  BkIcons.more => _Glyph([_Shape.path('M5 12h.01M12 12h.01M19 12h.01', stroke: 2.8)]),
  BkIcons.trash => _Glyph([_Shape.path('M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7')]),
  BkIcons.check => _Glyph([_Shape.path('M5 12.5l4.5 4.5L19 7.5')]),
  BkIcons.x => _Glyph([_Shape.path('M6 6l12 12M18 6L6 18')]),
  BkIcons.mic => _Glyph([_Shape.rect(9, 3, 6, 11, 3), _Shape.path('M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21')]),
  BkIcons.play => _Glyph([_Shape.path('M8.5 5.2v13.6L19 12z', fill: true)]),
  BkIcons.pause => _Glyph([_Shape.path('M8.5 5.5v13M15.5 5.5v13', stroke: 3)]),
  BkIcons.list => _Glyph([_Shape.path('M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01')]),
  BkIcons.moon => _Glyph([_Shape.path('M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z')]),
  BkIcons.back15 => _Glyph([_Shape.path('M4.5 12a7.5 7.5 0 1 0 2.4-5.5'), _Shape.path('M4 3.5v4h4')], label: '15'),
  BkIcons.fwd30 => _Glyph([_Shape.path('M19.5 12a7.5 7.5 0 1 1-2.4-5.5'), _Shape.path('M20 3.5v4h-4')], label: '30'),
  BkIcons.arrowDown => _Glyph([_Shape.path('M12 5v14M6 13l6 6 6-6')]),
  BkIcons.arrowUp => _Glyph([_Shape.path('M12 19V5M6 11l6-6 6 6')]),
  BkIcons.signOut => _Glyph([_Shape.path('M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9')]),
  BkIcons.playBooks => _Glyph([_Shape.path('M9 7.5v9l7.5-4.5z', fill: true)]),
  // An open volume: manga and comics.
  BkIcons.pages => _Glyph([_Shape.path('M12 6.5C9.5 4.8 6.5 4.5 3.5 5.2v13.3c3-.7 6-.4 8.5 1.3 2.5-1.7 5.5-2 8.5-1.3V5.2c-3-.7-6-.4-8.5 1.3zM12 6.5v13.3')]),
  BkIcons.forward => _Glyph([_Shape.path('M9 5l7 7-7 7')]),
  BkIcons.settings => _Glyph([_Shape.path('M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4')]),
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
  const BkIcon(this.icon, {super.key, this.size = 24, this.color, this.label});
  final BkIcons icon;
  final double size;

  /// Defaults to the surrounding icon colour.
  final Color? color;

  /// What a screen reader says. Leave out when the icon sits next to its own text.
  final String? label;

  @override
  Widget build(BuildContext context) {
    final paint = CustomPaint(
      size: Size.square(size),
      painter: _IconPainter(_glyph(icon), color ?? IconTheme.of(context).color ?? Theme.of(context).colorScheme.onSurface),
    );
    return label == null ? ExcludeSemantics(child: paint) : Semantics(label: label, image: true, child: paint);
  }
}

class _IconPainter extends CustomPainter {
  _IconPainter(this.glyph, this.color);
  final _Glyph glyph;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final scale = size.width / 24;
    canvas.save();
    canvas.scale(scale);
    for (final shape in glyph.shapes) {
      final paint = Paint()
        ..color = color
        ..isAntiAlias = true;
      if (shape.fill) {
        paint.style = PaintingStyle.fill;
      } else {
        paint
          ..style = PaintingStyle.stroke
          ..strokeWidth = shape.stroke ?? 1.8
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round;
      }
      canvas.drawPath(shape.path, paint);
    }
    final label = glyph.label;
    if (label != null) {
      final text = TextPainter(
        text: TextSpan(
          text: label,
          style: TextStyle(fontFamily: 'Figtree', fontSize: 7, fontWeight: FontWeight.w700, color: color, height: 1),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      // The design sets the number's baseline at y = 15, centred on x = 12.
      final baseline = text.computeDistanceToActualBaseline(TextBaseline.alphabetic);
      text.paint(canvas, Offset(12 - text.width / 2, 15 - baseline));
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_IconPainter old) => old.glyph != glyph || old.color != color;
}
