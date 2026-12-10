import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'api.dart';
import 'icons.dart';
import 'main.dart';
import 'theme.dart';

export 'icons.dart';
export 'theme.dart';

/// Cloth colours for a book with no cover picture, and the ink that reads on each.
const _cloth = [
  (Color(0xFF3D5246), Color(0xFFF1E6D0)),
  (Color(0xFF5A3A3A), Color(0xFFF3E3CF)),
  (Color(0xFFB5622E), Color(0xFF1A120B)),
  (Color(0xFF2F3E57), Color(0xFFE9E2D2)),
  (Color(0xFFCFC4A6), Color(0xFF2A241A)),
  (Color(0xFF6B2F3A), Color(0xFFF1DCC8)),
  (Color(0xFF27495A), Color(0xFFE6EEF0)),
  (Color(0xFF7A2A1C), Color(0xFFF2E2C4)),
];

/// A book's cover, two wide by three tall. Without a picture it is a plain cloth cover with the title set on it.
class Cover extends StatelessWidget {
  const Cover(this.book, {super.key, required this.width, this.radius = 4, this.shadow = false});
  final Book book;
  final double width;
  final double radius;
  final bool shadow;

  @override
  Widget build(BuildContext context) {
    final (cloth, ink) = _cloth[book.id.codeUnits.fold<int>(0, (sum, unit) => sum + unit) % _cloth.length];
    final placeholder = Container(
      color: cloth,
      alignment: Alignment.topLeft,
      padding: EdgeInsets.symmetric(horizontal: width * 0.09, vertical: width * 0.11),
      child: Text(
        book.title,
        maxLines: 5,
        overflow: TextOverflow.ellipsis,
        style: serif((width * 0.135).clamp(7, 22), weight: FontWeight.w600, color: ink, height: 1.15),
      ),
    );
    return ExcludeSemantics(
      child: Container(
        width: width,
        height: width * 1.5,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(radius),
          // Falls below the cover, so the top of a scrolling page does not cut it off.
          boxShadow: shadow
              ? [
                  BoxShadow(
                    color: Bk.of(context).dark ? const Color(0x73000000) : const Color(0x38000000),
                    blurRadius: 24,
                    spreadRadius: -6,
                    offset: const Offset(0, 14),
                  ),
                ]
              : null,
        ),
        clipBehavior: Clip.antiAlias,
        child: book.coverUrl == null
            ? placeholder
            : Image.network(
                book.coverUrl!,
                fit: BoxFit.cover,
                width: width,
                height: width * 1.5,
                errorBuilder: (_, _, _) => placeholder,
                frameBuilder: (_, child, frame, sync) => sync || frame != null ? child : placeholder,
              ),
      ),
    );
  }
}

/// For a screen with no tab bar: the phone's navigation bar takes the page colour.
class PageBars extends StatelessWidget {
  const PageBars({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: c.systemBars(under: c.bg),
      child: child,
    );
  }
}

/// The mark on a book that has narrated audio.
class AudioChip extends StatelessWidget {
  const AudioChip({super.key, this.large = false});
  final bool large;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return Container(
      height: large ? 22 : 20,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      decoration: BoxDecoration(color: c.accent, borderRadius: BorderRadius.circular(11)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          BkIcon(BkIcons.headphones, size: large ? 13 : 12, color: c.onAccent),
          const SizedBox(width: 4),
          Text(
            'Audio',
            style: sans(large ? 12 : 11, weight: FontWeight.w700, color: c.onAccent, height: 1),
          ),
        ],
      ),
    );
  }
}

/// The mark on a book that came from the reader's Google Play Books library.
class PlayBooksChip extends StatelessWidget {
  const PlayBooksChip({super.key});

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return Container(
      height: 20,
      padding: const EdgeInsets.only(left: 4, right: 8),
      decoration: BoxDecoration(color: c.surface2, borderRadius: BorderRadius.circular(10)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          BkIcon(BkIcons.playBooks, size: 12, color: c.text),
          const SizedBox(width: 2),
          Text(
            'Play Books',
            style: sans(11, weight: FontWeight.w600, color: c.text, height: 1),
          ),
        ],
      ),
    );
  }
}

/// A small pill with a tick, as on "Saved" and "Finished".
class TickChip extends StatelessWidget {
  const TickChip(this.label, {super.key});
  final String label;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return Container(
      height: 22,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      decoration: BoxDecoration(color: c.surface2, borderRadius: BorderRadius.circular(11)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          BkIcon(BkIcons.check, size: 12, color: c.text),
          const SizedBox(width: 4),
          Text(
            label,
            style: sans(12, weight: FontWeight.w600, color: c.text, height: 1),
          ),
        ],
      ),
    );
  }
}

/// A star and the rating next to it.
class StarRating extends StatelessWidget {
  const StarRating(this.rating, {super.key, this.color, this.bold = false});
  final Rating rating;
  final Color? color;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    final ink = color ?? Bk.of(context).text;
    return Semantics(
      label: 'Rated ${ratingText(rating.average)} out of 5',
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          BkIcon(BkIcons.star, size: 13, color: ink),
          const SizedBox(width: 3),
          Text(
            ratingText(rating.average),
            style: sans(13, weight: bold ? FontWeight.w700 : FontWeight.w400, color: ink, tabular: true),
          ),
        ],
      ),
    );
  }
}

/// A thin progress bar.
class ThinBar extends StatelessWidget {
  const ThinBar(this.value, {super.key, this.height = 6, this.track});
  final double value;
  final double height;
  final Color? track;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    return ExcludeSemantics(
      child: ClipRRect(
        borderRadius: BorderRadius.circular(height / 2),
        child: Container(
          height: height,
          color: track ?? c.track,
          alignment: Alignment.centerLeft,
          child: FractionallySizedBox(
            widthFactor: value.clamp(0.0, 1.0),
            heightFactor: 1,
            child: ColoredBox(color: c.accent),
          ),
        ),
      ),
    );
  }
}

/// Small capitals over a group: "READING NOW".
class Caps extends StatelessWidget {
  const Caps(this.text, {super.key, this.color});
  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) => Semantics(
    header: true,
    child: Text(
      text.toUpperCase(),
      style: sans(13, weight: FontWeight.w600, color: color ?? Bk.of(context).muted, spacing: 1.56, height: 1.3),
    ),
  );
}

/// The name of a screen, at its top left, with room for one control on the right.
class ScreenHeader extends StatelessWidget {
  const ScreenHeader(this.title, {super.key, this.trailing});
  final String title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
    child: Row(
      children: [
        Expanded(
          child: Semantics(
            header: true,
            child: Text(
              title,
              style: serif(30, weight: FontWeight.w500, color: Bk.of(context).text, height: 44 / 30),
            ),
          ),
        ),
        ?trailing,
      ],
    ),
  );
}

/// A round 44 px button holding one icon.
class RoundIconButton extends StatelessWidget {
  const RoundIconButton(
    this.icon, {
    super.key,
    required this.tooltip,
    required this.onPressed,
    this.color,
    this.background,
    this.iconSize = 24,
    this.size = 44,
  });
  final BkIcons icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final Color? color;
  final Color? background;
  final double iconSize;
  final double size;

  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: tooltip,
    onPressed: onPressed,
    padding: EdgeInsets.zero,
    constraints: BoxConstraints.tightFor(width: size, height: size),
    style: IconButton.styleFrom(backgroundColor: background, tapTargetSize: MaterialTapTargetSize.shrinkWrap),
    icon: BkIcon(icon, size: iconSize, color: color ?? Bk.of(context).text),
  );
}

enum BkButtonKind { primary, secondary, destructive }

/// The app's button: filled for the main action, outlined for the others.
class BkButton extends StatelessWidget {
  const BkButton({super.key, required this.label, required this.onPressed, this.icon, this.kind = BkButtonKind.primary, this.height = 52, this.leading});
  final String label;
  final VoidCallback? onPressed;
  final BkIcons? icon;
  final BkButtonKind kind;
  final double height;

  /// Shown in place of [icon], for a spinner.
  final Widget? leading;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    final primary = kind == BkButtonKind.primary;
    final ink = switch (kind) {
      BkButtonKind.primary => c.onAccent,
      BkButtonKind.secondary => c.text,
      BkButtonKind.destructive => c.danger,
    };
    final radius = height >= 52 ? 14.0 : 12.0;
    final size = height >= 54 ? 17.0 : (height >= 52 ? 16.0 : 15.0);
    final style = ButtonStyle(
      minimumSize: WidgetStatePropertyAll(Size(0, height)),
      padding: const WidgetStatePropertyAll(EdgeInsets.symmetric(horizontal: 18)),
      shape: WidgetStatePropertyAll(RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius))),
      side: primary ? null : WidgetStatePropertyAll(BorderSide(color: kind == BkButtonKind.destructive ? c.danger : c.fieldBorder)),
      backgroundColor: WidgetStateProperty.resolveWith((states) {
        if (!primary) return kind == BkButtonKind.destructive ? Colors.transparent : c.surface;
        return states.contains(WidgetState.disabled) ? c.accent.withValues(alpha: 0.45) : c.accent;
      }),
      foregroundColor: WidgetStateProperty.resolveWith((states) => states.contains(WidgetState.disabled) && !primary ? ink.withValues(alpha: 0.6) : ink),
      overlayColor: WidgetStatePropertyAll(ink.withValues(alpha: 0.08)),
      textStyle: WidgetStatePropertyAll(sans(size, weight: primary ? FontWeight.w700 : FontWeight.w600)),
      elevation: const WidgetStatePropertyAll(0),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
    );
    final child = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (leading != null) ...[
          leading!,
          const SizedBox(width: 10),
        ] else if (icon != null) ...[
          BkIcon(icon!, size: 20, color: ink),
          const SizedBox(width: 10),
        ],
        Flexible(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis)),
      ],
    );
    return primary ? FilledButton(style: style, onPressed: onPressed, child: child) : OutlinedButton(style: style, onPressed: onPressed, child: child);
  }
}

/// Two or three choices side by side, one of them picked. With [pill], fully rounded and only as wide as its words.
class Segmented<T> extends StatelessWidget {
  const Segmented({
    super.key,
    required this.choices,
    required this.selected,
    required this.onSelected,
    this.pill = false,
    this.track,
    this.ink,
    this.accent,
    this.onAccent,
  });
  final List<(T, String)> choices;
  final T? selected;
  final ValueChanged<T> onSelected;
  final bool pill;
  final Color? track, ink, accent, onAccent;

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    final radius = pill ? 999.0 : 12.0;
    Widget segment((T, String) choice) {
      final on = choice.$1 == selected;
      return Semantics(
        button: true,
        selected: on,
        child: Material(
          color: on ? (accent ?? c.accent) : Colors.transparent,
          borderRadius: BorderRadius.circular(radius),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: () => onSelected(choice.$1),
            child: Container(
              height: pill ? 40 : 44,
              alignment: Alignment.center,
              padding: EdgeInsets.symmetric(horizontal: pill ? 20 : 6),
              child: Text(
                choice.$2,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: sans(14, weight: FontWeight.w600, color: on ? (onAccent ?? c.onAccent) : (ink ?? c.text)),
              ),
            ),
          ),
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(color: track ?? c.surface2, borderRadius: BorderRadius.circular(pill ? 999 : 14)),
      child: Row(
        mainAxisSize: pill ? MainAxisSize.min : MainAxisSize.max,
        children: [
          for (final (i, choice) in choices.indexed) ...[if (i > 0) const SizedBox(width: 2), if (pill) segment(choice) else Expanded(child: segment(choice))],
        ],
      ),
    );
  }
}

/// A message with a retry button, shown in place of content that failed to load.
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
            style: sans(15, color: Bk.of(context).muted, height: 1.5),
          ),
          if (onRetry != null) ...[const SizedBox(height: 16), BkButton(label: 'Try again', kind: BkButtonKind.secondary, height: 48, onPressed: onRetry)],
        ],
      ),
    ),
  );
}

/// A short line in the middle of an otherwise empty screen.
class EmptyNote extends StatelessWidget {
  const EmptyNote(this.message, {super.key});
  final String message;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(32),
      child: Text(
        message,
        textAlign: TextAlign.center,
        style: sans(15, color: Bk.of(context).muted, height: 1.5),
      ),
    ),
  );
}

/// Shows [error] in a snack bar. If the sign-in was rejected, returns to the sign-in screen.
void reportError(BuildContext context, Object error) {
  if (error is ApiException && error.signedOut) {
    AppScope.of(context).session.signOut();
    return;
  }
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error is ApiException ? error.message : 'Something went wrong.')));
}

String clock(Duration d) {
  final h = d.inHours;
  final m = d.inMinutes.remainder(60);
  final s = d.inSeconds.remainder(60).toString().padLeft(2, '0');
  return h > 0 ? '$h:${m.toString().padLeft(2, '0')}:$s' : '$m:$s';
}

/// "11 h 35 min", "43 min".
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

/// One or two decimals: 4.29, 4.4, 4.0.
String ratingText(double average) {
  final two = average.toStringAsFixed(2);
  return two.endsWith('0') ? two.substring(0, two.length - 1) : two;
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
