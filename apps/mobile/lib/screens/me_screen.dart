import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../config.dart';
import '../main.dart';
import '../stores.dart';
import '../updates.dart';
import '../widgets.dart';

/// Me: the account, app updates, Play Books, the server, and signing out.
class MeScreen extends StatefulWidget {
  const MeScreen({super.key});

  @override
  State<MeScreen> createState() => _MeScreenState();
}

class _MeScreenState extends State<MeScreen> with SingleTickerProviderStateMixin {
  /// null while checking.
  AppUpdate? _update;
  bool _checked = false;
  bool? _connected;
  late final AnimationController _spin = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));

  @override
  void initState() {
    super.initState();
    _check();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_connected == null) {
      AppScope.of(context).session.api?.ping().then((ok) {
        if (mounted) setState(() => _connected = ok);
      });
    }
  }

  @override
  void dispose() {
    _spin.dispose();
    super.dispose();
  }

  Future<void> _check() async {
    setState(() => _checked = false);
    final update = await AppUpdate.check();
    if (mounted) {
      setState(() {
        _update = update;
        _checked = true;
      });
    }
  }

  /// A real Play Books sync on the server, then fresh shelves. An older server without the sync
  /// endpoint only refreshes the shelves, as before.
  Future<void> _sync(ShelfStore shelf) async {
    if (!calm(context)) _spin.repeat();
    final api = AppScope.of(context).session.api;
    String? message;
    var synced = false;
    try {
      await api?.playSync();
      synced = api != null;
    } on ApiException catch (e) {
      if (e.status == 409) {
        message = 'Play Books is not connected. Connect it in Admin, Settings, on the web.';
      } else if (e.status != 404) {
        message = e.message;
      }
    } catch (_) {
      message = 'Could not reach the server';
    }
    await shelf.load();
    if (!mounted) return;
    _spin.stop();
    _spin.reset();
    showToast(message ?? (shelf.error != null ? 'Could not reach the server' : synced ? 'Synced with Play Books' : 'Shelves are up to date'));
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final session = scope.session;
    final stores = Stores.of(context);
    final host = session.server.replaceFirst(RegExp(r'^https?://'), '');
    return SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: stores.shelf,
        builder: (context, _) {
          final owned = (stores.shelf.books ?? const []).where((b) => b.shelf.owned).toList();
          return ListView(
            padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.paddingOf(context).bottom + 16),
            children: [
              Rise(
                child: Semantics(
                  header: true,
                  child: Text('Me', style: display(32, color: Dn.text)),
                ),
              ),
              const SizedBox(height: 16),
              Rise(
                index: 1,
                child: Panel(
                  child: Row(
                    children: [
                      Container(
                        width: 52,
                        height: 52,
                        decoration: const BoxDecoration(color: Dn.ink3, shape: BoxShape.circle),
                        alignment: Alignment.center,
                        child: const BkIcon(BkIcons.me, color: Dn.gold),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(session.method == 'google' ? 'Your Google account' : 'Your Bookly', style: display(19, color: Dn.text)),
                            const SizedBox(height: 2),
                            Row(
                              children: [
                                Container(
                                  width: 8,
                                  height: 8,
                                  decoration: const BoxDecoration(color: Dn.ok, shape: BoxShape.circle),
                                ),
                                const SizedBox(width: 6),
                                Flexible(
                                  child: Text(switch (session.method) {
                                    'google' => 'Signed in with Google',
                                    'password' => 'Signed in with your password',
                                    _ => 'Signed in',
                                  }, style: sans(13, color: Dn.text2)),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Rise(index: 2, child: _updateCard()),
              const SizedBox(height: 26),
              const Rise(index: 3, child: Eyebrow('Sync', header: true)),
              const SizedBox(height: 10),
              Rise(
                index: 3,
                child: Panel(
                  padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
                  child: Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(color: const Color(0x245FD3A0), borderRadius: BorderRadius.circular(12)),
                        alignment: Alignment.center,
                        child: const BkIcon(BkIcons.openBook, size: 20, color: Dn.ok),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Google Play Books',
                              style: sans(14, weight: FontWeight.w700, color: Dn.text),
                            ),
                            Text(
                              owned.isEmpty
                                  ? 'Link it in Admin › Settings on the website; its books show on your shelves.'
                                  : owned.length <= 3
                                  ? '${owned.map((b) => b.book.title).join(', ')} came from here'
                                  : '${plural(owned.length, 'book')} came from your Play Books library',
                              style: sans(12, color: Dn.text2, height: 1.35),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Press(
                        onTap: stores.shelf.loading ? null : () => _sync(stores.shelf),
                        label: 'Sync with Play Books',
                        excludeChildSemantics: true,
                        radius: 999,
                        child: Container(
                          height: 44,
                          padding: const EdgeInsets.symmetric(horizontal: 14),
                          decoration: BoxDecoration(color: Dn.ink3, borderRadius: BorderRadius.circular(999)),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              RotationTransition(
                                turns: _spin,
                                child: const BkIcon(BkIcons.refresh, size: 18, color: Dn.text),
                              ),
                              const SizedBox(width: 6),
                              Text(
                                stores.shelf.loading ? 'Syncing' : 'Sync',
                                style: sans(13, weight: FontWeight.w700, color: Dn.text),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 26),
              const Rise(index: 4, child: Eyebrow('Server', header: true)),
              const SizedBox(height: 10),
              Rise(
                index: 4,
                child: Panel(
                  padding: const EdgeInsets.all(14),
                  child: Row(
                    children: [
                      const BkIcon(BkIcons.server, size: 20, color: Dn.text2),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              host,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: sans(14, weight: FontWeight.w700, color: Dn.text),
                            ),
                            Text(appVersion == 'dev' ? 'Development build' : 'Version $appVersion', style: sans(12, color: Dn.text3)),
                          ],
                        ),
                      ),
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(color: _connected == false ? Dn.danger : (_connected == true ? Dn.ok : Dn.text3), shape: BoxShape.circle),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        _connected == null ? 'Checking' : (_connected! ? 'Connected' : 'Offline'),
                        style: sans(12, weight: FontWeight.w700, color: _connected == false ? Dn.danger : (_connected == true ? Dn.ok : Dn.text3)),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 22),
              Rise(
                index: 5,
                child: PillButton(label: 'Sign out', icon: BkIcons.signOut, kind: PillKind.danger, onTap: session.signOut),
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _updateCard() {
    final update = _update;
    final dev = appVersion == 'dev';
    final (title, sub, color, bg, border) = !_checked
        ? ('Checking for updates…', 'Asking the server for the newest build', Dn.text2, Dn.ink1, Dn.line)
        : update != null
        ? (
            'Bookly ${update.version} is ready',
            'You have $appVersion. The new APK downloads and Android installs it.',
            Dn.gold,
            Dn.goldSoft,
            const Color(0x59F5B544),
          )
        : dev
        ? ('Development build', 'Release builds tell you here when a new version is out.', Dn.text2, Dn.ink1, Dn.line)
        : ('Bookly is up to date', 'Version $appVersion', Dn.ok, const Color(0x1A5FD3A0), const Color(0x405FD3A0));
    return AnimatedContainer(
      duration: motion(context, 400),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: border),
      ),
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(color: const Color(0x590B0C16), borderRadius: BorderRadius.circular(12)),
            alignment: Alignment.center,
            child: !_checked
                ? const Spinner(size: 18, color: Dn.text2)
                : BkIcon(update == null && !dev ? BkIcons.check : BkIcons.update, size: 20, color: color),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: sans(14, weight: FontWeight.w800, color: Dn.text),
                ),
                Text(sub, style: sans(12, color: Dn.text2, height: 1.35)),
              ],
            ),
          ),
          if (update != null) ...[
            const SizedBox(width: 8),
            PillButton(label: 'Update', height: 44, expand: false, fontSize: 14, onTap: () => unawaited(installUpdate(update))),
          ] else if (_checked)
            RoundButton(BkIcons.refresh, label: 'Check for updates', iconSize: 18, onTap: _check),
        ],
      ),
    );
  }
}
