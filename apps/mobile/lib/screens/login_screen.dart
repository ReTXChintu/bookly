import 'package:flutter/material.dart';

import '../config.dart';
import '../api.dart';
import '../main.dart';
import '../widgets.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _password = TextEditingController();
  final _passwordFocus = FocusNode();
  bool _showPassword = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _password.dispose();
    _passwordFocus.dispose();
    super.dispose();
  }

  Future<void> _google() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await AppScope.of(context).session.signInWithGoogle();
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _signIn() async {
    if (_password.text.isEmpty) {
      setState(() => _error = 'Enter your password.');
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await AppScope.of(context).session.signIn(_password.text);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    final input = sans(16, color: c.text, height: 1.5);
    return PageBars(
      child: Scaffold(
        body: SafeArea(
          child: LayoutBuilder(
            builder: (context, box) => SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 40, 16, 24),
              child: ConstrainedBox(
                // Fills the screen, so a failed sign-in is reported at the foot of it as the design shows.
                constraints: BoxConstraints(minHeight: box.maxHeight - 64),
                child: IntrinsicHeight(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const _Bookshelf(),
                      const SizedBox(height: 28),
                      Semantics(
                        header: true,
                        child: Text(
                          'Bookly',
                          style: serif(40, weight: FontWeight.w500, color: c.text, height: 1.1),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text('Find a book, see what readers think of it, and have it read to you.', style: sans(16, color: c.muted, height: 1.5)),
                      const SizedBox(height: 40),
                      OutlinedButton(
                        onPressed: _busy ? null : _google,
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size.fromHeight(54),
                          foregroundColor: c.text,
                          side: BorderSide(color: c.border),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          textStyle: sans(17, weight: FontWeight.w600),
                        ),
                        child: Row(mainAxisSize: MainAxisSize.min, children: [
                          const _GoogleMark(),
                          const SizedBox(width: 12),
                          Text(_busy ? 'Signing in…' : 'Continue with Google'),
                        ]),
                      ),
                      const SizedBox(height: 18),
                      Row(children: [
                        Expanded(child: Divider(color: c.border)),
                        Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Text('or your password', style: sans(13, color: c.muted))),
                        Expanded(child: Divider(color: c.border)),
                      ]),
                      const SizedBox(height: 18),
                      _Label('Password'),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _password,
                        focusNode: _passwordFocus,
                        obscureText: !_showPassword,
                        autocorrect: false,
                        enableSuggestions: false,
                        style: input,
                        onSubmitted: (_) => _signIn(),
                        decoration: InputDecoration(
                          // The eye: 44 px, shows or hides what was typed.
                          suffixIconConstraints: const BoxConstraints(minWidth: 52, minHeight: 44),
                          suffixIcon: Padding(
                            padding: const EdgeInsets.only(right: 4),
                            child: IconButton(
                              tooltip: _showPassword ? 'Hide password' : 'Show password',
                              isSelected: _showPassword,
                              constraints: const BoxConstraints.tightFor(width: 44, height: 44),
                              padding: EdgeInsets.zero,
                              style: IconButton.styleFrom(
                                backgroundColor: c.dark ? null : c.surface2,
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              ),
                              icon: BkIcon(_showPassword ? BkIcons.eyeOff : BkIcons.eye, size: 22, color: c.muted),
                              onPressed: () => setState(() => _showPassword = !_showPassword),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 24),
                      BkButton(label: _busy ? 'Signing in…' : 'Sign in', height: 54, onPressed: _busy ? null : _signIn),
                      const SizedBox(height: 18),
                      Text(
                        'One reader, one password. There is no sign-up.\nBookly ${appVersion == 'dev' ? 'development build' : 'v$appVersion'}',
                        textAlign: TextAlign.center,
                        style: sans(13, color: c.muted, height: 1.5),
                      ),
                      const Spacer(),
                      if (_error != null) ...[
                        const SizedBox(height: 24),
                        Semantics(
                          liveRegion: true,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                            decoration: BoxDecoration(
                              color: c.errorBg,
                              border: Border.all(color: c.errorBorder),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Text(_error!, style: sans(14, color: c.danger, height: 1.45)),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Label extends StatelessWidget {
  const _Label(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Text(
    text,
    style: sans(14, weight: FontWeight.w600, color: Bk.of(context).text),
  );
}

/// A row of book spines standing on a shelf, the last one leaning.
class _Bookshelf extends StatelessWidget {
  const _Bookshelf();

  static const _spines = [
    (26.0, 112.0, Color(0xFF3D5246)),
    (18.0, 96.0, Color(0xFFB5622E)),
    (30.0, 124.0, Color(0xFF2F3E57)),
    (20.0, 104.0, Color(0xFFCFC4A6)),
    (24.0, 116.0, Color(0xFF6B2F3A)),
  ];

  @override
  Widget build(BuildContext context) {
    final c = Bk.of(context);
    Widget spine(double width, double height, Color color) => Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: color,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(3)),
      ),
    );
    return ExcludeSemantics(
      child: Container(
        height: 132,
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: c.border, width: 2)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            for (final (width, height, color) in _spines) Padding(padding: const EdgeInsets.only(right: 5), child: spine(width, height, color)),
            Padding(
              padding: const EdgeInsets.only(left: 4),
              child: Transform.rotate(angle: 9 * 3.1415926535 / 180, alignment: Alignment.bottomLeft, child: spine(22, 100, c.accent)),
            ),
          ],
        ),
      ),
    );
  }
}

/// Google's "G" in its four colours, drawn: a ring in four arcs and the bar across it.
class _GoogleMark extends StatelessWidget {
  const _GoogleMark();

  @override
  Widget build(BuildContext context) => const SizedBox(width: 20, height: 20, child: CustomPaint(painter: _GooglePainter()));
}

class _GooglePainter extends CustomPainter {
  const _GooglePainter();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 48);
    final ring = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 9.6;
    const rect = Rect.fromLTWH(4.8, 4.8, 38.4, 38.4);
    canvas.drawArc(rect, -2.36, 1.62, false, ring..color = const Color(0xFFEA4335));
    canvas.drawArc(rect, 2.36, 1.5, false, ring..color = const Color(0xFFFBBC05));
    canvas.drawArc(rect, 0.75, 1.62, false, ring..color = const Color(0xFF34A853));
    canvas.drawArc(rect, -0.05, 0.8, false, ring..color = const Color(0xFF4285F4));
    canvas.drawRect(const Rect.fromLTRB(24, 19.5, 44.5, 28.5), Paint()..color = const Color(0xFF4285F4));
  }

  @override
  bool shouldRepaint(_GooglePainter oldDelegate) => false;
}
