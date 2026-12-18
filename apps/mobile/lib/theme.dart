import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// "Desert Night": the colours of the redesign (a desert night sky, lamplight gold, starlight violet).
/// Book covers are the colour; the chrome stays quiet. Dark only.
abstract final class Dn {
  /// Page ground.
  static const ink0 = Color(0xFF0B0C16);

  /// Raised surface: cards, panels.
  static const ink1 = Color(0xFF121422);

  /// Higher surface: inputs, hovered rows, the mini-player.
  static const ink2 = Color(0xFF1A1D30);

  /// Chips, pressed states, borders on hover, the unfilled part of a bar.
  static const ink3 = Color(0xFF252A42);

  /// Hairlines and card borders (white at 8%).
  static const line = Color(0x14FFFFFF);

  /// A slightly stronger hairline (white at 10%), for floating things.
  static const line2 = Color(0x1AFFFFFF);

  /// Primary text, a warm white.
  static const text = Color(0xFFF4EFE6);

  /// Secondary text (at least 7:1 on ink-0).
  static const text2 = Color(0xFFB7B4C9);

  /// Captions (at least 4.5:1 on ink-0 and ink-1).
  static const text3 = Color(0xFF8C8AA3);

  /// Longer passages set in Literata.
  static const prose = Color(0xFFDCD6CB);

  /// The reading accent: primary buttons, progress, stars.
  static const gold = Color(0xFFF5B544);

  /// Text on gold.
  static const goldInk = Color(0xFF1B1203);

  /// Gold at 14%, for tinted backgrounds.
  static const goldSoft = Color(0x24F5B544);

  /// The listening accent: audio, narration, voices, the read-along highlight.
  static const violet = Color(0xFFA99BFF);

  /// Violet at 16%: tints and the spoken-sentence highlight.
  static const violetSoft = Color(0x29A99BFF);

  /// Light violet text on a violet-soft chip.
  static const violetInk = Color(0xFFD9D3FF);

  /// Done, saved, connected.
  static const ok = Color(0xFF5FD3A0);

  /// Errors, remove.
  static const danger = Color(0xFFFF7A6B);

  /// The brand mark's terracotta.
  static const mark = Color(0xFFB9602C);

  static const shadow = BoxShadow(color: Color(0xB3000000), blurRadius: 40, spreadRadius: -12, offset: Offset(0, 18));

  /// Status and navigation bars over the night ground.
  static const systemBars = SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: Brightness.light,
    statusBarBrightness: Brightness.dark,
    systemNavigationBarColor: ink0,
    systemNavigationBarDividerColor: ink0,
    systemNavigationBarIconBrightness: Brightness.light,
  );
}

List<FontVariation> _weight(FontWeight weight) => [FontVariation('wght', weight.value.toDouble())];

/// Fraunces, the display face: screen titles, book titles, big numbers.
TextStyle display(double size, {FontWeight weight = FontWeight.w600, Color? color, double? height, double tracking = -0.02}) => TextStyle(
  fontFamily: 'Fraunces',
  fontSize: size,
  fontWeight: weight,
  fontVariations: [..._weight(weight), FontVariation('opsz', size.clamp(9, 144).toDouble())],
  letterSpacing: size * tracking,
  color: color,
  height: height,
  leadingDistribution: TextLeadingDistribution.even,
);

/// Manrope, the interface face: navigation, buttons, labels, meta.
TextStyle sans(double size, {FontWeight weight = FontWeight.w500, Color? color, double? height, double? spacing, bool tabular = false}) => TextStyle(
  fontFamily: 'Manrope',
  fontSize: size,
  fontWeight: weight,
  fontVariations: _weight(weight),
  color: color,
  height: height,
  letterSpacing: spacing,
  leadingDistribution: TextLeadingDistribution.even,
  fontFeatures: tabular ? const [FontFeature.tabularFigures()] : null,
);

/// Literata, the reading face: descriptions, reviews, the read-along text.
TextStyle serif(double size, {FontWeight weight = FontWeight.w400, Color? color, double? height, FontStyle? style}) => TextStyle(
  fontFamily: 'Literata',
  fontSize: size,
  fontWeight: weight,
  color: color,
  height: height,
  fontStyle: style,
  leadingDistribution: TextLeadingDistribution.even,
);

/// Small capitals over a group: Manrope 11, bold, wide tracking.
TextStyle eyebrowStyle([Color color = Dn.text3]) => sans(11, weight: FontWeight.w700, color: color, spacing: 11 * 0.14, height: 1.4);

/// The Material theme under the app's own widgets: dialogs, menus, sheets and text fields take their look from it.
ThemeData buildTheme() {
  final scheme = const ColorScheme.dark(
    primary: Dn.gold,
    onPrimary: Dn.goldInk,
    secondary: Dn.violet,
    onSecondary: Dn.ink0,
    surface: Dn.ink0,
    onSurface: Dn.text,
    onSurfaceVariant: Dn.text2,
    surfaceContainerLowest: Dn.ink0,
    surfaceContainerLow: Dn.ink1,
    surfaceContainer: Dn.ink1,
    surfaceContainerHigh: Dn.ink2,
    surfaceContainerHighest: Dn.ink3,
    outline: Dn.ink3,
    outlineVariant: Dn.line,
    error: Dn.danger,
    inverseSurface: Dn.ink3,
    onInverseSurface: Dn.text,
  );
  final base = ThemeData(colorScheme: scheme, useMaterial3: true, fontFamily: 'Manrope', brightness: Brightness.dark);
  OutlineInputBorder field(Color color, [double width = 1]) => OutlineInputBorder(
    borderRadius: BorderRadius.circular(14),
    borderSide: BorderSide(color: color, width: width),
  );
  return base.copyWith(
    scaffoldBackgroundColor: Dn.ink0,
    splashFactory: InkSparkle.splashFactory,
    highlightColor: Colors.white.withValues(alpha: 0.03),
    splashColor: Colors.white.withValues(alpha: 0.05),
    focusColor: Dn.goldSoft,
    textTheme: base.textTheme.apply(bodyColor: Dn.text, displayColor: Dn.text, fontFamily: 'Manrope'),
    iconTheme: const IconThemeData(color: Dn.text),
    dividerTheme: const DividerThemeData(color: Dn.line, thickness: 1, space: 1),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: Dn.gold, linearTrackColor: Dn.ink3, circularTrackColor: Colors.transparent),
    textSelectionTheme: TextSelectionThemeData(cursorColor: Dn.gold, selectionColor: Dn.gold.withValues(alpha: 0.3), selectionHandleColor: Dn.gold),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Dn.ink2,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
      hintStyle: sans(16, color: Dn.text3, height: 1.5),
      border: field(Dn.line),
      enabledBorder: field(Dn.line),
      focusedBorder: field(Dn.gold, 1.5),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: Dn.ink2,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Dn.line2),
      ),
      textStyle: sans(15, color: Dn.text),
    ),
    bottomSheetTheme: const BottomSheetThemeData(backgroundColor: Colors.transparent, elevation: 0, surfaceTintColor: Colors.transparent),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Dn.ink3,
      contentTextStyle: sans(13, weight: FontWeight.w600, color: Dn.text, height: 1.35),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: Dn.line2),
      ),
    ),
    tooltipTheme: TooltipThemeData(
      decoration: BoxDecoration(color: Dn.ink3, borderRadius: BorderRadius.circular(8)),
      textStyle: sans(13, color: Dn.text),
    ),
    sliderTheme: const SliderThemeData(activeTrackColor: Dn.gold, inactiveTrackColor: Dn.ink3, thumbColor: Dn.text, overlayColor: Color(0x40F5B544)),
  );
}
