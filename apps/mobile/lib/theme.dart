import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Bookly's colours, as named in the design's Foundations page.
class Bk {
  const Bk({
    required this.dark,
    required this.bg,
    required this.surface,
    required this.surface2,
    required this.border,
    required this.fieldBorder,
    required this.divider,
    required this.track,
    required this.text,
    required this.prose,
    required this.muted,
    required this.accent,
    required this.onAccent,
    required this.danger,
    required this.errorBg,
    required this.errorBorder,
  });

  final bool dark;

  /// The screen behind everything.
  final Color bg;

  /// Cards, fields and the tab bar.
  final Color surface;

  /// Chips, the now-playing bar and the track of a segmented control.
  final Color surface2;
  final Color border;
  final Color fieldBorder;

  /// The hairline between rows of a list.
  final Color divider;

  /// The unfilled part of a progress bar.
  final Color track;
  final Color text;

  /// Longer passages set in the reading face.
  final Color prose;
  final Color muted;
  final Color accent;
  final Color onAccent;
  final Color danger;
  final Color errorBg;
  final Color errorBorder;

  static const night = Bk(
    dark: true,
    bg: Color(0xFF14120F),
    surface: Color(0xFF1D1A16),
    surface2: Color(0xFF29251F),
    border: Color(0xFF38332B),
    fieldBorder: Color(0xFF38332B),
    divider: Color(0xFF29251F),
    track: Color(0xFF29251F),
    text: Color(0xFFECE7DE),
    prose: Color(0xFFDDD6CA),
    muted: Color(0xFFA39A8B),
    accent: Color(0xFFE0935F),
    onAccent: Color(0xFF1A120B),
    danger: Color(0xFFEC8A8A),
    errorBg: Color(0xFF241817),
    errorBorder: Color(0xFF5C3434),
  );

  static const day = Bk(
    dark: false,
    bg: Color(0xFFF7F4EE),
    surface: Color(0xFFFDFBF7),
    surface2: Color(0xFFEFEBE3),
    border: Color(0xFFE0DACD),
    fieldBorder: Color(0xFFD6CFC0),
    divider: Color(0xFFE6E0D4),
    track: Color(0xFFE4DED1),
    text: Color(0xFF1F1B16),
    prose: Color(0xFF3F382F),
    muted: Color(0xFF6F675B),
    accent: Color(0xFF9A4A1C),
    onAccent: Color(0xFFFFF8F1),
    danger: Color(0xFFA12A2A),
    errorBg: Color(0xFFF6DEDE),
    errorBorder: Color(0xFFE2B4B4),
  );

  static Bk of(BuildContext context) => Theme.of(context).brightness == Brightness.dark ? night : day;

  /// Status and navigation bar icons that can be seen on this palette. The navigation bar
  /// takes the colour of what sits above it: the tab bar by default, [under] elsewhere.
  SystemUiOverlayStyle systemBars({Color? under}) => SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: dark ? Brightness.light : Brightness.dark,
    statusBarBrightness: dark ? Brightness.dark : Brightness.light,
    systemNavigationBarColor: under ?? surface,
    systemNavigationBarDividerColor: under ?? surface,
    systemNavigationBarIconBrightness: dark ? Brightness.light : Brightness.dark,
  );
}

/// The reading face: titles, book text and anything quoted from a book or a review.
TextStyle serif(double size, {FontWeight weight = FontWeight.w400, Color? color, double? height, FontStyle? style}) => TextStyle(
  fontFamily: 'Literata',
  fontSize: size,
  fontWeight: weight,
  color: color,
  height: height,
  fontStyle: style,
  leadingDistribution: TextLeadingDistribution.even,
);

/// The interface face.
TextStyle sans(double size, {FontWeight weight = FontWeight.w400, Color? color, double? height, double? spacing, bool tabular = false}) => TextStyle(
  fontFamily: 'Figtree',
  fontSize: size,
  fontWeight: weight,
  color: color,
  height: height,
  letterSpacing: spacing,
  leadingDistribution: TextLeadingDistribution.even,
  fontFeatures: tabular ? const [FontFeature.tabularFigures()] : null,
);

/// The Material theme under the app's own widgets: dialogs, menus, snack bars and text fields take their look from it.
ThemeData buildTheme(Brightness brightness) {
  final c = brightness == Brightness.dark ? Bk.night : Bk.day;
  final scheme = ColorScheme.fromSeed(seedColor: const Color(0xFF9A4A1C), brightness: brightness).copyWith(
    primary: c.accent,
    onPrimary: c.onAccent,
    secondary: c.accent,
    onSecondary: c.onAccent,
    surface: c.bg,
    onSurface: c.text,
    onSurfaceVariant: c.muted,
    surfaceContainerLowest: c.bg,
    surfaceContainerLow: c.surface,
    surfaceContainer: c.surface,
    surfaceContainerHigh: c.surface2,
    surfaceContainerHighest: c.surface2,
    secondaryContainer: c.surface2,
    onSecondaryContainer: c.text,
    outline: c.fieldBorder,
    outlineVariant: c.border,
    error: c.danger,
    inverseSurface: c.dark ? const Color(0xFFECE7DE) : const Color(0xFF29251F),
    onInverseSurface: c.dark ? const Color(0xFF1F1B16) : const Color(0xFFECE7DE),
  );
  final base = ThemeData(colorScheme: scheme, useMaterial3: true, fontFamily: 'Figtree');
  OutlineInputBorder field(Color color, [double width = 1]) => OutlineInputBorder(
    borderRadius: BorderRadius.circular(12),
    borderSide: BorderSide(color: color, width: width),
  );
  return base.copyWith(
    scaffoldBackgroundColor: c.bg,
    splashFactory: InkSparkle.splashFactory,
    textTheme: base.textTheme.apply(bodyColor: c.text, displayColor: c.text),
    appBarTheme: AppBarTheme(backgroundColor: c.bg, surfaceTintColor: Colors.transparent, foregroundColor: c.text),
    dividerTheme: DividerThemeData(color: c.border, thickness: 1, space: 1),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: c.accent, linearTrackColor: c.track, circularTrackColor: Colors.transparent),
    textSelectionTheme: TextSelectionThemeData(cursorColor: c.accent, selectionColor: c.accent.withValues(alpha: 0.3), selectionHandleColor: c.accent),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: c.surface,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      hintStyle: sans(16, color: c.muted, height: 1.5),
      border: field(c.fieldBorder),
      enabledBorder: field(c.fieldBorder),
      focusedBorder: field(c.accent, 1.5),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: c.surface2,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: c.border),
      ),
      textStyle: sans(15, color: c.text),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: c.dark ? const Color(0xFFECE7DE) : const Color(0xFF29251F),
      contentTextStyle: sans(15, color: c.dark ? const Color(0xFF1F1B16) : const Color(0xFFECE7DE), height: 1.4),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    ),
    tooltipTheme: TooltipThemeData(
      decoration: BoxDecoration(color: c.dark ? const Color(0xFFECE7DE) : const Color(0xFF29251F), borderRadius: BorderRadius.circular(8)),
      textStyle: sans(13, color: c.dark ? const Color(0xFF1F1B16) : const Color(0xFFECE7DE)),
    ),
  );
}
