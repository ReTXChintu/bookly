import 'package:flutter/material.dart';

import '../api.dart';
import '../config.dart';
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
  void initState() {
    super.initState();
    _passwordFocus.addListener(() => setState(() {}));
  }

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
    final media = MediaQuery.of(context);
    return Scaffold(
      backgroundColor: Dn.ink0,
      body: Stack(
        children: [
          Positioned(top: -120, left: -80, width: 420, height: 440, child: const Glow(color: Color(0xFFE5C897), opacity: 0.4, breathe: true)),
          Positioned(top: 140, right: -140, width: 320, height: 320, child: const Glow(color: Dn.violet, opacity: 0.22, breathe: true)),
          SafeArea(
            child: LayoutBuilder(
              builder: (context, box) => SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(16, 40, 16, 24),
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: box.maxHeight - 64),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Rise(
                        child: Row(
                          children: [
                            Container(
                              width: 56,
                              height: 56,
                              decoration: BoxDecoration(
                                color: Dn.mark,
                                borderRadius: BorderRadius.circular(16),
                                boxShadow: const [BoxShadow(color: Color(0xCCB9602C), blurRadius: 30, spreadRadius: -8, offset: Offset(0, 12))],
                              ),
                              alignment: Alignment.center,
                              child: const BkIcon(BkIcons.logo, size: 34, color: Color(0xFFFFF6EA)),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 28),
                      Rise(
                        index: 1,
                        child: Semantics(
                          header: true,
                          child: Text('Bookly', style: display(44, color: Dn.text, height: 1.05)),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Rise(
                        index: 2,
                        child: Text('Find a book, see what readers think of it, and have it read to you.', style: sans(16, color: Dn.text2, height: 1.5)),
                      ),
                      SizedBox(height: media.size.height > 700 ? 48 : 32),
                      Rise(
                        index: 3,
                        child: PillButton(
                          label: _busy ? 'Signing in…' : 'Continue with Google',
                          leading: const _GoogleMark(),
                          kind: PillKind.gold,
                          height: 54,
                          onTap: _busy ? null : _google,
                        ),
                      ),
                      const SizedBox(height: 22),
                      Rise(
                        index: 4,
                        child: Row(
                          children: [
                            const Expanded(child: Divider(color: Dn.line)),
                            Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 12),
                              child: Text('or your password', style: sans(13, color: Dn.text3)),
                            ),
                            const Expanded(child: Divider(color: Dn.line)),
                          ],
                        ),
                      ),
                      const SizedBox(height: 18),
                      Rise(
                        index: 5,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              'Password',
                              style: sans(14, weight: FontWeight.w700, color: Dn.text),
                            ),
                            const SizedBox(height: 8),
                            TextField(
                              controller: _password,
                              focusNode: _passwordFocus,
                              obscureText: !_showPassword,
                              autocorrect: false,
                              enableSuggestions: false,
                              style: sans(16, color: Dn.text, height: 1.5),
                              onSubmitted: (_) => _signIn(),
                              decoration: InputDecoration(
                                suffixIconConstraints: const BoxConstraints(minWidth: 56, minHeight: 48),
                                suffixIcon: Padding(
                                  padding: const EdgeInsets.only(right: 4),
                                  child: RoundButton(
                                    _showPassword ? BkIcons.eyeOff : BkIcons.eye,
                                    label: _showPassword ? 'Hide password' : 'Show password',
                                    color: Dn.text2,
                                    onTap: () => setState(() => _showPassword = !_showPassword),
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 20),
                            PillButton(label: _busy ? 'Signing in…' : 'Sign in', kind: PillKind.ghost, height: 54, onTap: _busy ? null : _signIn),
                          ],
                        ),
                      ),
                      const SizedBox(height: 18),
                      Text(
                        'One reader, one password. There is no sign-up.\nBookly ${appVersion == 'dev' ? 'development build' : 'v$appVersion'}',
                        textAlign: TextAlign.center,
                        style: sans(12, color: Dn.text3, height: 1.5),
                      ),
                      AnimatedSize(
                        duration: motion(context, 300),
                        child: _error == null
                            ? const SizedBox(width: double.infinity)
                            : Padding(
                                padding: const EdgeInsets.only(top: 20),
                                child: Semantics(
                                  liveRegion: true,
                                  child: Container(
                                    padding: const EdgeInsets.all(14),
                                    decoration: BoxDecoration(
                                      color: const Color(0x1FFF7A6B),
                                      border: Border.all(color: const Color(0x59FF7A6B)),
                                      borderRadius: BorderRadius.circular(14),
                                    ),
                                    child: Text(_error!, style: sans(14, color: Dn.danger, height: 1.45)),
                                  ),
                                ),
                              ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Google's "G" in its four colours, on a white disc so it reads on gold.
class _GoogleMark extends StatelessWidget {
  const _GoogleMark();

  @override
  Widget build(BuildContext context) => Container(
    width: 26,
    height: 26,
    decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
    alignment: Alignment.center,
    child: const SizedBox(width: 16, height: 16, child: CustomPaint(painter: _GooglePainter())),
  );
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
