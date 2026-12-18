import 'dart:async';

import 'package:flutter/material.dart';

import 'api.dart';
import 'icons.dart';
import 'main.dart';
import 'motion.dart';
import 'theme.dart';

export 'icons.dart';
export 'motion.dart';
export 'theme.dart';

// --- covers --------------------------------------------------------------------------------

/// A book's cover, two wide by three tall, with the design's deep shadow and a hairline inside its edge.
/// Without a picture it is a typographic cover: the title in Fraunces on a block of colour.
/// With [heroTag], it flies between screens.
class BookCover extends StatelessWidget {
  const BookCover({
    super.key,
    required this.url,
    required this.title,
    this.author,
    required this.width,
    this.radius,
    this.heroTag,
    this.shadow = true,
    this.seed,
  });
  final String? url;
  final String title;
  final String? author;
  final double width;
  final double? radius;
  final Object? heroTag;
  final bool shadow;

  /// Picks the colour of a cover without a picture; the title when not given.
  final String? seed;

  BookCover.of(Book book, {Key? key, required double width, double? radius, Object? heroTag, bool shadow = true})
    : this(
        key: key,
        url: book.coverUrl,
        title: book.title,
        author: book.authors.firstOrNull,
        width: width,
        radius: radius,
        heroTag: heroTag,
        shadow: shadow,
        seed: book.id,
      );

  @override
  Widget build(BuildContext context) {
    // An infinite width fills the space across, two by three (inside rows that measure their height).
    final fill = width.isInfinite;
    final r = radius ?? (width < 80 ? 6.0 : 10.0);
    final height = fill ? null : width * 1.5;
    final placeholder = _Typographic(title: title, author: author, width: width, seed: seed ?? title);
    final picture = url == null || url!.isEmpty
        ? placeholder
        : Image.network(
            url!,
            fit: BoxFit.cover,
            width: fill ? double.infinity : width,
            height: fill ? double.infinity : height,
            cacheWidth: ((fill ? 180 : width) * MediaQuery.devicePixelRatioOf(context)).round().clamp(64, 900),
            errorBuilder: (_, _, _) => placeholder,
            frameBuilder: (context, child, frame, sync) {
              if (sync) return child;
              return Stack(
                fit: StackFit.expand,
                children: [
                  const ColoredBox(color: Dn.ink2),
                  AnimatedOpacity(opacity: frame == null ? 0 : 1, duration: motion(context, 380), curve: Curves.easeOut, child: child),
                ],
              );
            },
          );
    Widget cover = Container(
      width: fill ? null : width,
      height: height,
      decoration: BoxDecoration(color: Dn.ink2, borderRadius: BorderRadius.circular(r), boxShadow: shadow ? const [Dn.shadow] : null),
      foregroundDecoration: BoxDecoration(
        borderRadius: BorderRadius.circular(r),
        border: Border.all(color: const Color(0x1AFFFFFF)),
      ),
      clipBehavior: Clip.antiAlias,
      child: picture,
    );
    if (fill) cover = AspectRatio(aspectRatio: 2 / 3, child: cover);
    if (heroTag != null) {
      cover = Hero(tag: heroTag!, child: cover);
    }
    return ExcludeSemantics(child: cover);
  }
}

class _Typographic extends StatelessWidget {
  const _Typographic({required this.title, required this.author, required this.width, required this.seed});
  final String title;
  final String? author;
  final double width;
  final String seed;

  static const _blocks = [Color(0xFF2E3A59), Color(0xFF3D2F4F), Color(0xFF2F4A45), Color(0xFF5A3328), Color(0xFF34405E), Color(0xFF4A3A26)];

  @override
  Widget build(BuildContext context) {
    final color = _blocks[seed.codeUnits.fold<int>(0, (sum, unit) => sum + unit) % _blocks.length];
    final small = width < 70;
    final w = width.isInfinite ? 160.0 : width;
    return Container(
      color: color,
      alignment: Alignment.bottomLeft,
      padding: EdgeInsets.all(w * (small ? 0.1 : 0.09)),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            maxLines: small ? 4 : 5,
            overflow: TextOverflow.ellipsis,
            style: display((w * 0.15).clamp(8, 26), color: Dn.text, height: 1.05),
          ),
          if (author != null && !small) ...[
            SizedBox(height: w * 0.05),
            Text(
              author!,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: sans((w * 0.075).clamp(7, 12), weight: FontWeight.w600, color: Dn.text2),
            ),
          ],
        ],
      ),
    );
  }
}

// --- ratings -------------------------------------------------------------------------------

/// "4.5" or "3.73": one or two decimals, as the sources give them.
String ratingText(double average) {
  final two = average.toStringAsFixed(2);
  return two.endsWith('0') ? two.substring(0, two.length - 1) : two;
}

/// "★ 4.5 · Apple Books  8,104" on one line, the score in gold. Nothing for a book without ratings.
class RatingLine extends StatelessWidget {
  const RatingLine(this.rating, {super.key, this.size = 12, this.showCount = true, this.color = Dn.text2});
  final BestRating? rating;
  final double size;
  final bool showCount;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final r = rating;
    if (r == null) return const SizedBox.shrink();
    final count = !showCount
        ? null
        : r.few
        ? '(few ratings)'
        : '${countText(r.count)} ${r.count == 1 ? 'rating' : 'ratings'}';
    return Semantics(
      label: 'Rated ${ratingText(r.average)} out of 5 on ${r.name}${r.few ? ', from few ratings' : ', from ${r.count} ratings'}',
      excludeSemantics: true,
      child: Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 6,
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              BkIcon(BkIcons.star, size: size + 1, color: Dn.gold),
              const SizedBox(width: 4),
              Text(
                ratingText(r.average),
                style: sans(size, weight: FontWeight.w800, color: Dn.gold, tabular: true),
              ),
              Flexible(
                child: Text(
                  ' · ${r.name}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: sans(size, weight: FontWeight.w600, color: color),
                ),
              ),
            ],
          ),
          if (count != null)
            Text(
              count,
              style: sans(size, weight: FontWeight.w500, color: Dn.text3),
            ),
        ],
      ),
    );
  }
}

/// The rating under a cover in a shelf row: "★ 4.5 (few)" then the source on the next line.
class RatingStack extends StatelessWidget {
  const RatingStack(this.rating, {super.key});
  final BestRating? rating;

  @override
  Widget build(BuildContext context) {
    final r = rating;
    if (r == null) return const SizedBox.shrink();
    return Semantics(
      label: 'Rated ${ratingText(r.average)} on ${r.name}${r.few ? ', from few ratings' : ''}',
      excludeSemantics: true,
      child: Padding(
        padding: const EdgeInsets.only(top: 5),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const BkIcon(BkIcons.star, size: 12, color: Dn.gold),
                const SizedBox(width: 4),
                Text(
                  ratingText(r.average),
                  style: sans(12, weight: FontWeight.w800, color: Dn.gold, tabular: true),
                ),
                if (r.few) ...[
                  const SizedBox(width: 4),
                  Text(
                    '(few)',
                    style: sans(11, weight: FontWeight.w600, color: Dn.text3),
                  ),
                ],
              ],
            ),
            Text(
              r.name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: sans(11, weight: FontWeight.w600, color: Dn.text3),
            ),
          ],
        ),
      ),
    );
  }
}

// --- type and containers ---------------------------------------------------------------------

/// Small capitals over a group: "CONTINUE LISTENING".
class Eyebrow extends StatelessWidget {
  const Eyebrow(this.text, {super.key, this.color = Dn.text3, this.header = false});
  final String text;
  final Color color;
  final bool header;

  @override
  Widget build(BuildContext context) => Semantics(
    header: header,
    child: Text(text.toUpperCase(), style: eyebrowStyle(color), maxLines: 1, overflow: TextOverflow.ellipsis),
  );
}

/// A section's title in Fraunces, with an optional note or control on the right.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.title, {super.key, this.trailing, this.size = 22});
  final String title;
  final Widget? trailing;
  final double size;

  @override
  Widget build(BuildContext context) => Row(
    crossAxisAlignment: CrossAxisAlignment.end,
    children: [
      Expanded(
        child: Semantics(
          header: true,
          child: Text(title, style: display(size, color: Dn.text, height: 1.15)),
        ),
      ),
      if (trailing != null) ...[const SizedBox(width: 12), trailing!],
    ],
  );
}

/// The grey count or note at the right of a section title.
Widget trailingNote(String text, {Color color = Dn.text3}) => Padding(
  padding: const EdgeInsets.only(bottom: 2),
  child: Text(
    text,
    style: sans(12, weight: FontWeight.w700, color: color),
  ),
);

/// A raised card: ink-1, a hairline border, 20 px corners.
class Panel extends StatelessWidget {
  const Panel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = 20,
    this.color = Dn.ink1,
    this.border = Dn.line,
    this.clip = false,
  });
  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final Color color;
  final Color border;
  final bool clip;

  @override
  Widget build(BuildContext context) => Container(
    padding: padding,
    clipBehavior: clip ? Clip.antiAlias : Clip.none,
    decoration: BoxDecoration(
      color: color,
      borderRadius: BorderRadius.circular(radius),
      border: Border.all(color: border),
    ),
    child: child,
  );
}

enum PillKind { gold, violet, ghost, quiet, danger }

/// The app's button: gold for reading actions, violet for listening ones, ghost for the rest.
class PillButton extends StatelessWidget {
  const PillButton({
    super.key,
    required this.label,
    required this.onTap,
    this.icon,
    this.kind = PillKind.gold,
    this.height = 52,
    this.expand = true,
    this.radius,
    this.leading,
    this.semanticLabel,
    this.fontSize,
  });
  final String label;
  final VoidCallback? onTap;
  final BkIcons? icon;
  final PillKind kind;
  final double height;
  final bool expand;
  final double? radius;

  /// Shown in place of [icon]: a spinner, say.
  final Widget? leading;
  final String? semanticLabel;
  final double? fontSize;

  @override
  Widget build(BuildContext context) {
    final (bg, ink, border) = switch (kind) {
      PillKind.gold => (Dn.gold, Dn.goldInk, Dn.gold),
      PillKind.violet => (Dn.violet, Dn.ink0, Dn.violet),
      PillKind.ghost => (Dn.ink2, Dn.text, const Color(0x1AFFFFFF)),
      PillKind.quiet => (Colors.transparent, Dn.text, Dn.line),
      PillKind.danger => (Colors.transparent, Dn.danger, const Color(0x59FF7A6B)),
    };
    final disabled = onTap == null;
    final r = radius ?? (height >= 50 ? 14 : 999);
    final content = Row(
      mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (leading != null) ...[leading!, const SizedBox(width: 8)] else if (icon != null) ...[BkIcon(icon!, size: 20, color: ink), const SizedBox(width: 8)],
        Flexible(
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: sans(
              fontSize ?? (height >= 50 ? 15 : 14),
              weight: kind == PillKind.ghost || kind == PillKind.quiet ? FontWeight.w700 : FontWeight.w800,
              color: ink,
            ),
          ),
        ),
      ],
    );
    return Opacity(
      opacity: disabled ? 0.55 : 1,
      child: Press(
        onTap: onTap,
        radius: r,
        scale: 0.97,
        label: semanticLabel ?? label,
        excludeChildSemantics: true,
        child: AnimatedContainer(
          duration: motion(context, 250),
          height: height,
          padding: const EdgeInsets.symmetric(horizontal: 18),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(r),
            border: Border.all(color: border, width: kind == PillKind.gold || kind == PillKind.violet ? 0 : 1),
            boxShadow: kind == PillKind.violet && !disabled
                ? const [BoxShadow(color: Color(0x66A99BFF), blurRadius: 28, spreadRadius: -8, offset: Offset(0, 10))]
                : null,
          ),
          child: content,
        ),
      ),
    );
  }
}

/// A round button holding one icon, at least 48 dp, with what it does for screen readers.
class RoundButton extends StatelessWidget {
  const RoundButton(
    this.icon, {
    super.key,
    required this.label,
    required this.onTap,
    this.size = 48,
    this.iconSize = 22,
    this.color = Dn.text2,
    this.background,
    this.fill,
  });
  final BkIcons icon;
  final String label;
  final VoidCallback? onTap;
  final double size;
  final double iconSize;
  final Color color;
  final Color? background;
  final Color? fill;

  @override
  Widget build(BuildContext context) => Press(
    onTap: onTap,
    label: label,
    tooltip: label,
    radius: size / 2,
    excludeChildSemantics: true,
    child: Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: background, shape: BoxShape.circle),
      alignment: Alignment.center,
      child: BkIcon(icon, size: iconSize, color: color, fill: fill),
    ),
  );
}

/// A small rounded tag: a genre, "197 pages", "Audiobook".
class Tag extends StatelessWidget {
  const Tag(this.label, {super.key, this.background = Dn.ink3, this.color = Dn.text2, this.dot});
  final String label;
  final Color background;
  final Color color;
  final Color? dot;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(999)),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (dot != null) ...[
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(color: dot, shape: BoxShape.circle),
          ),
          const SizedBox(width: 5),
        ],
        Text(
          label,
          style: sans(12, weight: FontWeight.w700, color: color),
        ),
      ],
    ),
  );
}

/// A message with a retry button, in place of content that failed to load.
class Problem extends StatelessWidget {
  const Problem({super.key, required this.message, this.onRetry});
  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            message,
            textAlign: TextAlign.center,
            style: sans(15, color: Dn.text2, height: 1.5),
          ),
          if (onRetry != null) ...[const SizedBox(height: 16), PillButton(label: 'Try again', kind: PillKind.gold, height: 48, expand: false, onTap: onRetry)],
        ],
      ),
    ),
  );
}

/// A short line in the middle of an otherwise empty space.
class EmptyNote extends StatelessWidget {
  const EmptyNote(this.title, {super.key, this.message});
  final String title;
  final String? message;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 32),
    child: Column(
      children: [
        Text(
          title,
          textAlign: TextAlign.center,
          style: display(20, color: Dn.text),
        ),
        if (message != null) ...[
          const SizedBox(height: 6),
          Text(
            message!,
            textAlign: TextAlign.center,
            style: sans(13, color: Dn.text3, height: 1.45),
          ),
        ],
      ],
    ),
  );
}

/// A loading spinner in the gold accent.
class Spinner extends StatelessWidget {
  const Spinner({super.key, this.size = 28, this.color = Dn.gold});
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: size,
    height: size,
    child: CircularProgressIndicator(strokeWidth: 2.5, color: color),
  );
}

// --- routes and sheets -------------------------------------------------------------------------

/// A screen coming in: it fades and rises a little, as the design's screens do. Nothing moves under reduced motion.
Route<T> pageRoute<T>(BuildContext context, Widget page) {
  final still = calm(context);
  return PageRouteBuilder<T>(
    transitionDuration: still ? Duration.zero : const Duration(milliseconds: 460),
    reverseTransitionDuration: still ? Duration.zero : const Duration(milliseconds: 260),
    pageBuilder: (_, _, _) => page,
    transitionsBuilder: (context, animation, secondary, child) {
      if (still) return child;
      final t = CurvedAnimation(parent: animation, curve: easeOut, reverseCurve: Curves.easeIn);
      return FadeTransition(
        opacity: t,
        child: AnimatedBuilder(
          animation: t,
          child: child,
          builder: (context, child) => Transform.translate(
            offset: Offset(0, 18 * (1 - t.value)),
            child: Transform.scale(scale: 0.985 + 0.015 * t.value, child: child),
          ),
        ),
      );
    },
  );
}

/// A full-screen layer sliding up from the bottom: the player.
Route<T> slideUpRoute<T>(BuildContext context, Widget page) {
  final still = calm(context);
  return PageRouteBuilder<T>(
    opaque: true,
    transitionDuration: still ? Duration.zero : const Duration(milliseconds: 500),
    reverseTransitionDuration: still ? Duration.zero : const Duration(milliseconds: 300),
    pageBuilder: (_, _, _) => page,
    transitionsBuilder: (context, animation, secondary, child) {
      if (still) return child;
      return SlideTransition(
        position: Tween(
          begin: const Offset(0, 1),
          end: Offset.zero,
        ).animate(CurvedAnimation(parent: animation, curve: easeOut, reverseCurve: const Cubic(0.4, 0, 1, 1))),
        child: child,
      );
    },
  );
}

/// A bottom sheet in the design's look: ink-1, rounded top, a handle, a title and a close button.
Future<T?> showDnSheet<T>(BuildContext context, {required String title, String? subtitle, required Widget Function(BuildContext sheetContext) builder}) {
  return showModalBottomSheet<T>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    barrierColor: const Color(0xA305060C),
    builder: (sheetContext) {
      final screen = MediaQuery.sizeOf(sheetContext);
      return Container(
        constraints: BoxConstraints(maxHeight: screen.height * 0.78),
        decoration: const BoxDecoration(
          color: Dn.ink1,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
          border: Border(top: BorderSide(color: Dn.line2)),
          boxShadow: [BoxShadow(color: Color(0x80000000), blurRadius: 50, offset: Offset(0, -20))],
        ),
        padding: EdgeInsets.only(bottom: 12 + MediaQuery.paddingOf(sheetContext).bottom),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                margin: const EdgeInsets.only(top: 10),
                width: 38,
                height: 4,
                decoration: BoxDecoration(color: const Color(0x40F4EFE6), borderRadius: BorderRadius.circular(4)),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 6, 8, 6),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Semantics(
                          header: true,
                          child: Text(title, style: display(20, color: Dn.text)),
                        ),
                        if (subtitle != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Text(subtitle, style: sans(12, color: Dn.text3, height: 1.4)),
                          ),
                      ],
                    ),
                  ),
                  RoundButton(BkIcons.x, label: 'Close', iconSize: 20, onTap: () => Navigator.of(sheetContext).pop()),
                ],
              ),
            ),
            Flexible(child: builder(sheetContext)),
          ],
        ),
      );
    },
  );
}

/// One row of a sheet's list: a chapter, a sleep time, a shelf.
class SheetRow extends StatelessWidget {
  const SheetRow({super.key, required this.on, required this.onTap, required this.child, this.minHeight = 56, this.onColor = Dn.violetSoft});
  final bool on;
  final VoidCallback onTap;
  final Widget child;
  final double minHeight;
  final Color onColor;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 4),
    child: Press(
      onTap: onTap,
      selected: on,
      scale: 0.98,
      child: AnimatedContainer(
        duration: motion(context, 250),
        constraints: BoxConstraints(minHeight: minHeight),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(color: on ? onColor : Colors.transparent, borderRadius: BorderRadius.circular(14)),
        alignment: Alignment.centerLeft,
        child: child,
      ),
    ),
  );
}

// --- toasts ------------------------------------------------------------------------------------

class ToastData {
  ToastData(this.message, this.undo) : id = DateTime.now().microsecondsSinceEpoch;
  final String message;
  final VoidCallback? undo;
  final int id;
}

/// The toast on screen, if any. Toasts slide up from the bottom and leave after about three seconds.
final toasts = ValueNotifier<ToastData?>(null);

/// How far above the screen's bottom edge toasts sit: over the tab bar and the mini-player.
final toastLift = ValueNotifier<double>(16);

Timer? _toastTimer;

void showToast(String message, {VoidCallback? undo}) {
  _toastTimer?.cancel();
  final data = ToastData(message, undo);
  toasts.value = data;
  _toastTimer = Timer(Duration(milliseconds: undo == null ? 3000 : 5000), () {
    if (toasts.value?.id == data.id) toasts.value = null;
  });
}

/// Sits over the whole app and shows [toasts].
class ToastHost extends StatelessWidget {
  const ToastHost({super.key});

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<double>(
    valueListenable: toastLift,
    builder: (context, lift, _) => ValueListenableBuilder<ToastData?>(
      valueListenable: toasts,
      builder: (context, toast, _) => Positioned(
        left: 16,
        right: 16,
        bottom: lift + MediaQuery.paddingOf(context).bottom,
        child: AnimatedSwitcher(
          duration: motion(context, 420),
          reverseDuration: motion(context, 220),
          switchInCurve: easeOut,
          transitionBuilder: (child, animation) => FadeTransition(
            opacity: animation,
            child: SlideTransition(
              position: Tween(begin: const Offset(0, 0.5), end: Offset.zero).animate(animation),
              child: ScaleTransition(scale: Tween(begin: 0.96, end: 1.0).animate(animation), child: child),
            ),
          ),
          child: toast == null ? const SizedBox.shrink() : _Toast(key: ValueKey(toast.id), toast: toast),
        ),
      ),
    ),
  );
}

class _Toast extends StatelessWidget {
  const _Toast({super.key, required this.toast});
  final ToastData toast;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Material(
      type: MaterialType.transparency,
      child: Container(
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.fromLTRB(16, 6, 6, 6),
        decoration: BoxDecoration(
          color: Dn.ink3,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: Dn.line2),
          boxShadow: const [BoxShadow(color: Color(0xCC000000), blurRadius: 44, spreadRadius: -12, offset: Offset(0, 20))],
        ),
        child: Row(
          children: [
            Container(
              width: 8,
              height: 8,
              decoration: const BoxDecoration(color: Dn.gold, shape: BoxShape.circle),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text(
                  toast.message,
                  style: sans(13, weight: FontWeight.w600, color: Dn.text, height: 1.35),
                ),
              ),
            ),
            if (toast.undo != null)
              Press(
                onTap: () {
                  toasts.value = null;
                  toast.undo!();
                },
                radius: 12,
                label: 'Undo',
                excludeChildSemantics: true,
                child: Container(
                  height: 48,
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  alignment: Alignment.center,
                  child: Text(
                    'Undo',
                    style: sans(13, weight: FontWeight.w800, color: Dn.gold),
                  ),
                ),
              ),
          ],
        ),
      ),
    ),
  );
}

/// Shows [error] in a toast. If the sign-in was rejected, returns to the sign-in screen.
void reportError(BuildContext context, Object error) {
  if (error is ApiException && error.signedOut) {
    AppScope.of(context).session.signOut();
    return;
  }
  showToast(error is ApiException ? error.message : 'Something went wrong.');
}

// --- words -------------------------------------------------------------------------------------

String clock(Duration d) {
  final h = d.inHours;
  final m = d.inMinutes.remainder(60);
  final s = d.inSeconds.remainder(60).toString().padLeft(2, '0');
  return h > 0 ? '$h:${m.toString().padLeft(2, '0')}:$s' : '$m:$s';
}

/// "3 h 47 min", "43 min".
String spokenLength(double seconds) {
  final minutes = (seconds / 60).round();
  if (minutes < 1) return 'under a minute';
  return minutes >= 60 ? '${minutes ~/ 60} h ${minutes % 60} min' : '$minutes min';
}

/// "312 MB", "1.4 GB".
String fileSize(int bytes) {
  const mb = 1024 * 1024;
  if (bytes >= 1024 * mb) return '${(bytes / (1024 * mb)).toStringAsFixed(1)} GB';
  if (bytes >= 10 * mb) return '${(bytes / mb).round()} MB';
  if (bytes >= mb ~/ 10) return '${(bytes / mb).toStringAsFixed(1)} MB';
  return '${(bytes / 1024).ceil()} KB';
}

/// "4.4M", "12,180", "507".
String countText(int count) {
  if (count >= 1000000) return '${(count / 1000000).toStringAsFixed(1)}M';
  final digits = '$count';
  final out = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) out.write(',');
    out.write(digits[i]);
  }
  return out.toString();
}

String plural(int count, String one, [String? many]) => '$count ${count == 1 ? one : (many ?? '${one}s')}';

const shelfNames = {'reading': 'Reading now', 'want': 'Want to read', 'read': 'Finished', 'library': 'Library'};

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/// "4 Dec 2026".
String shortDate(DateTime date) => '${date.day} ${_months[date.month - 1]} ${date.year}';
