import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'theme.dart';

/// Motion helpers for the Desert Night look. Everything here settles at once when the phone asks for
/// less motion (Settings › Accessibility › Remove animations): [calm] is true then.

/// The phone asks for less motion.
bool calm(BuildContext context) => MediaQuery.disableAnimationsOf(context);

/// [ms] long, or nothing at all when the phone asks for less motion.
Duration motion(BuildContext context, int ms) => calm(context) ? Duration.zero : Duration(milliseconds: ms);

/// The design's ease-out: cubic-bezier(.2,.8,.2,1).
const easeOut = Cubic(0.2, 0.8, 0.2, 1);

/// A little overshoot, for presses and knobs: cubic-bezier(.3,1.6,.5,1).
const springy = Cubic(0.3, 1.6, 0.5, 1);

/// Keys of things that have already made their entrance, so a list scrolled back does not replay it.
final Set<Object> _risen = {};

/// The staggered fade-up entrance: 14 px up and in, over 520 ms, [index] × 60 ms after the screen opens.
/// With [once], an item keyed the same way rises only the first time it is ever built.
class Rise extends StatefulWidget {
  const Rise({super.key, required this.child, this.index = 0, this.once, this.offset = 14, this.scale = 1});
  final Widget child;
  final int index;
  final Object? once;
  final double offset;

  /// Starting scale, for cards that also grow in (0.94 for the feed's new cards).
  final double scale;

  @override
  State<Rise> createState() => _RiseState();
}

class _RiseState extends State<Rise> with SingleTickerProviderStateMixin {
  AnimationController? _controller;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_controller != null) return;
    final seen = widget.once != null && _risen.contains(widget.once);
    final skip = calm(context) || seen;
    _controller = AnimationController(vsync: this, duration: const Duration(milliseconds: 520), value: skip ? 1 : 0);
    if (widget.once != null) _risen.add(widget.once!);
    if (!skip) {
      Future.delayed(Duration(milliseconds: math.min(widget.index, 12) * 60), () {
        if (mounted) _controller!.forward();
      });
    }
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final controller = _controller!;
    return AnimatedBuilder(
      animation: controller,
      child: widget.child,
      builder: (context, child) {
        final t = easeOut.transform(controller.value);
        if (t >= 1) return child!;
        return Opacity(
          opacity: t,
          child: Transform.translate(
            offset: Offset(0, widget.offset * (1 - t)),
            child: widget.scale == 1 ? child : Transform.scale(scale: widget.scale + (1 - widget.scale) * t, child: child),
          ),
        );
      },
    );
  }
}

/// A loading placeholder with a highlight sweeping across it.
class Skeleton extends StatefulWidget {
  const Skeleton({super.key, this.width, this.height = 12, this.radius = 8, this.widthFactor});
  final double? width;
  final double height;
  final double radius;

  /// A share of the available width, instead of [width].
  final double? widthFactor;

  @override
  State<Skeleton> createState() => _SkeletonState();
}

class _SkeletonState extends State<Skeleton> with SingleTickerProviderStateMixin {
  late final AnimationController _sweep = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (calm(context)) {
      _sweep.stop();
    } else if (!_sweep.isAnimating) {
      _sweep.repeat();
    }
  }

  @override
  void dispose() {
    _sweep.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final box = ClipRRect(
      borderRadius: BorderRadius.circular(widget.radius),
      child: SizedBox(
        width: widget.width,
        height: widget.height,
        child: AnimatedBuilder(
          animation: _sweep,
          builder: (context, _) => CustomPaint(painter: _SweepPainter(calm(context) ? -1 : _sweep.value)),
        ),
      ),
    );
    final sized = widget.widthFactor == null ? box : FractionallySizedBox(widthFactor: widget.widthFactor, alignment: Alignment.centerLeft, child: box);
    return ExcludeSemantics(child: sized);
  }
}

class _SweepPainter extends CustomPainter {
  _SweepPainter(this.t);

  /// 0 to 1 across the sweep; below 0 for no highlight.
  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = Dn.ink2);
    if (t < 0) return;
    // A soft band 45% wide moving from -120% to 260% of its width, as in the design.
    final band = math.max(size.width * 0.45, 40.0);
    final x = -band * 1.2 + (band * 3.8) * t;
    final rect = Rect.fromLTWH(x, 0, band, size.height);
    canvas.drawRect(rect, Paint()..shader = const LinearGradient(colors: [Color(0x00FFFFFF), Color(0x14FFFFFF), Color(0x00FFFFFF)]).createShader(rect));
  }

  @override
  bool shouldRepaint(_SweepPainter old) => old.t != t;
}

/// Three or four violet bars bouncing like an equaliser, while something plays.
class EqBars extends StatefulWidget {
  const EqBars({super.key, this.bars = 3, this.height = 14, this.color = Dn.violet, this.playing = true});
  final int bars;
  final double height;
  final Color color;
  final bool playing;

  @override
  State<EqBars> createState() => _EqBarsState();
}

class _EqBarsState extends State<EqBars> with SingleTickerProviderStateMixin {
  late final AnimationController _beat = AnimationController(vsync: this, duration: const Duration(milliseconds: 1800));
  static const _phases = [0.0, 0.36, 0.68, 0.17];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(EqBars old) {
    super.didUpdateWidget(old);
    _sync();
  }

  void _sync() {
    final move = widget.playing && !calm(context);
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
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SizedBox(
      height: widget.height,
      child: AnimatedBuilder(
        animation: _beat,
        builder: (context, _) => Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            for (var i = 0; i < widget.bars; i++)
              Container(
                width: 3,
                // Up and down like the design's `alternate` keyframes, each bar a little out of step.
                height:
                    widget.height *
                    (_beat.isAnimating ? 0.22 + 0.78 * (0.5 - 0.5 * math.cos(((_beat.value + _phases[i % 4]) % 1) * 2 * math.pi)) : 0.55 + 0.15 * (i % 2)),
                margin: EdgeInsets.only(left: i == 0 ? 0 : 2),
                decoration: BoxDecoration(color: widget.color, borderRadius: BorderRadius.circular(2)),
              ),
          ],
        ),
      ),
    ),
  );
}

/// The soft circle of a book's cover colour glowing behind it, breathing slowly when [breathe] is on.
class Glow extends StatefulWidget {
  const Glow({super.key, required this.color, this.opacity = 0.55, this.breathe = false});
  final Color color;
  final double opacity;
  final bool breathe;

  @override
  State<Glow> createState() => _GlowState();
}

class _GlowState extends State<Glow> with SingleTickerProviderStateMixin {
  late final AnimationController _breath = AnimationController(vsync: this, duration: const Duration(seconds: 6));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (widget.breathe && !calm(context)) {
      if (!_breath.isAnimating) _breath.repeat();
    } else {
      _breath.stop();
    }
  }

  @override
  void dispose() {
    _breath.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: AnimatedBuilder(
      animation: _breath,
      builder: (context, _) {
        // 50% of the way through: a little larger and dimmer, like the design's `breathe`.
        final s = 0.5 - 0.5 * math.cos(_breath.value * 2 * math.pi);
        return Transform.scale(
          scale: 1 + 0.07 * s,
          child: TweenAnimationBuilder<Color?>(
            tween: ColorTween(end: widget.color),
            duration: motion(context, 600),
            builder: (context, color, _) {
              final c = color ?? widget.color;
              final o = widget.opacity * (1 - 0.25 * s);
              return DecoratedBox(
                decoration: BoxDecoration(
                  gradient: RadialGradient(
                    // A soft disc that holds its colour most of the way out, like the design's blurred radial.
                    colors: [
                      c.withValues(alpha: o),
                      c.withValues(alpha: o * 0.8),
                      c.withValues(alpha: o * 0.38),
                      c.withValues(alpha: o * 0.1),
                      c.withValues(alpha: 0),
                    ],
                    stops: const [0, 0.42, 0.7, 0.88, 1],
                  ),
                ),
              );
            },
          ),
        );
      },
    ),
  );
}

/// A ring pulsing out of a round play button, and a dashed one turning slowly, while audio plays.
class PlayRings extends StatefulWidget {
  const PlayRings({super.key, required this.playing, required this.size, this.dashed = true, this.child});
  final bool playing;
  final double size;
  final bool dashed;
  final Widget? child;

  @override
  State<PlayRings> createState() => _PlayRingsState();
}

class _PlayRingsState extends State<PlayRings> with TickerProviderStateMixin {
  late final AnimationController _pulse = AnimationController(vsync: this, duration: const Duration(milliseconds: 1800));
  late final AnimationController _spin = AnimationController(vsync: this, duration: const Duration(seconds: 10));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(PlayRings old) {
    super.didUpdateWidget(old);
    _sync();
  }

  void _sync() {
    final on = widget.playing && !calm(context);
    for (final c in [_pulse, _spin]) {
      if (on && !c.isAnimating) c.repeat();
      if (!on && c.isAnimating) c.stop();
    }
  }

  @override
  void dispose() {
    _pulse.dispose();
    _spin.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final on = widget.playing && !calm(context);
    return SizedBox(
      width: widget.size,
      height: widget.size,
      child: Stack(
        clipBehavior: Clip.none,
        alignment: Alignment.center,
        children: [
          if (on)
            AnimatedBuilder(
              animation: _pulse,
              builder: (context, _) {
                final t = Curves.easeOut.transform(_pulse.value);
                return IgnorePointer(
                  child: Transform.scale(
                    scale: (widget.size + 14) / widget.size * (0.94 + 0.4 * t),
                    child: Container(
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        border: Border.all(color: Dn.violet.withValues(alpha: 0.6 * (1 - t)), width: 2),
                      ),
                    ),
                  ),
                );
              },
            ),
          if (on && widget.dashed)
            Positioned(
              left: -14,
              top: -14,
              right: -14,
              bottom: -14,
              child: IgnorePointer(
                child: RotationTransition(
                  turns: _spin,
                  child: const CustomPaint(painter: _DashedRing()),
                ),
              ),
            ),
          ?widget.child,
        ],
      ),
    );
  }
}

class _DashedRing extends CustomPainter {
  const _DashedRing();

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = Dn.violet.withValues(alpha: 0.42)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5
      ..strokeCap = StrokeCap.round;
    final rect = Offset.zero & size;
    const dashes = 36;
    for (var i = 0; i < dashes; i++) {
      canvas.drawArc(rect.deflate(1), i * 2 * math.pi / dashes, math.pi / dashes * 0.9, false, paint);
    }
  }

  @override
  bool shouldRepaint(_DashedRing old) => false;
}

/// A bar that fills from the left to [value] (0 to 1), growing in when it first shows and easing between values.
class GrowBar extends StatelessWidget {
  const GrowBar(this.value, {super.key, this.height = 4, this.color = Dn.gold, this.track = Dn.ink3, this.rtl = false, this.delay = 0});
  final double value;
  final double height;
  final Color color;
  final Color track;

  /// Fills from the right, for a manga read right to left.
  final bool rtl;
  final int delay;

  @override
  Widget build(BuildContext context) {
    final target = value.clamp(0.0, 1.0);
    return ExcludeSemantics(
      child: ClipRRect(
        borderRadius: BorderRadius.circular(height),
        child: Container(
          height: height,
          color: track,
          child: TweenAnimationBuilder<double>(
            tween: Tween(begin: calm(context) ? target : 0, end: target),
            duration: motion(context, 900 + delay),
            curve: Interval(delay / (900 + delay), 1, curve: easeOut),
            builder: (context, v, _) => FractionallySizedBox(
              alignment: rtl ? Alignment.centerRight : Alignment.centerLeft,
              widthFactor: v,
              heightFactor: 1,
              child: DecoratedBox(
                decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(height)),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Anything that can be pressed: shrinks a touch under the finger and springs back, with a gold
/// ring when focused from a keyboard. [label] and [button] go to screen readers.
class Press extends StatefulWidget {
  const Press({
    super.key,
    required this.child,
    required this.onTap,
    this.onLongPress,
    this.label,
    this.radius = 14,
    this.scale = 0.96,
    this.selected,
    this.excludeChildSemantics = false,
    this.tooltip,
  });
  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final String? label;
  final double radius;
  final double scale;
  final bool? selected;
  final bool excludeChildSemantics;
  final String? tooltip;

  @override
  State<Press> createState() => _PressState();
}

class _PressState extends State<Press> {
  bool _down = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(widget.radius);
    Widget result = Semantics(
      button: true,
      enabled: widget.onTap != null,
      label: widget.label,
      selected: widget.selected,
      excludeSemantics: widget.excludeChildSemantics,
      child: AnimatedScale(
        scale: _down ? widget.scale : 1,
        duration: motion(context, _down ? 120 : 260),
        curve: _down ? Curves.easeOut : springy,
        child: Material(
          type: MaterialType.transparency,
          borderRadius: radius,
          child: InkWell(
            onTap: widget.onTap,
            onLongPress: widget.onLongPress,
            borderRadius: radius,
            onHighlightChanged: (down) => setState(() => _down = down),
            onFocusChange: (focused) => setState(() => _focused = focused),
            splashFactory: NoSplash.splashFactory,
            highlightColor: Colors.white.withValues(alpha: 0.04),
            focusColor: Colors.transparent,
            child: DecoratedBox(
              position: DecorationPosition.foreground,
              decoration: BoxDecoration(
                borderRadius: radius,
                border: _focused ? Border.all(color: Dn.gold, width: 2) : null,
              ),
              child: widget.child,
            ),
          ),
        ),
      ),
    );
    if (widget.tooltip != null) result = Tooltip(message: widget.tooltip!, excludeFromSemantics: true, child: result);
    return result;
  }
}
