import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';

import 'config.dart';
import 'widgets.dart';

/// The newest released build, as the server reports it (apps/web/src/app/api/app-version).
class AppUpdate {
  const AppUpdate(this.version, this.downloadUrl);
  final String version;
  final String downloadUrl;

  /// The installed app has no store to update it, so this is how it learns of a new build.
  static Future<AppUpdate?> check() async {
    try {
      final response = await http.get(Uri.parse('$apiBaseUrl/api/app-version')).timeout(const Duration(seconds: 10));
      if (response.statusCode != 200) return null;
      final data = jsonDecode(response.body) as Map<String, dynamic>;
      final update = AppUpdate(data['version'] as String, data['androidDownloadUrl'] as String);
      return isNewer(update.version, appVersion) ? update : null;
    } catch (_) {
      return null; // offline, or an older server: no banner
    }
  }

  /// True if [remote] is a newer major.minor.patch than [current]. Never for a "dev" build.
  static bool isNewer(String remote, String current) {
    List<int>? parse(String v) {
      final parts = v.split('.').map(int.tryParse).toList();
      return parts.length == 3 && !parts.contains(null) ? parts.cast<int>() : null;
    }

    final r = parse(remote), c = parse(current);
    if (r == null || c == null) return false;
    for (var i = 0; i < 3; i++) {
      if (r[i] != c[i]) return r[i] > c[i];
    }
    return false;
  }
}

/// "Bookly 0.4.0 is out": a card at the top of Home when the server has a newer build.
/// Dismissed for this visit only; it comes back next time the app opens until the update is installed.
class UpdateBanner extends StatefulWidget {
  const UpdateBanner({super.key});

  @override
  State<UpdateBanner> createState() => _UpdateBannerState();
}

class _UpdateBannerState extends State<UpdateBanner> {
  AppUpdate? _update;
  bool _dismissed = false;

  @override
  void initState() {
    super.initState();
    AppUpdate.check().then((update) {
      if (mounted && update != null) setState(() => _update = update);
    });
  }

  @override
  Widget build(BuildContext context) {
    final update = _update;
    return AnimatedSize(
      duration: motion(context, 380),
      curve: easeOut,
      child: update == null || _dismissed
          ? const SizedBox(width: double.infinity)
          : Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Rise(
                child: Container(
                  padding: const EdgeInsets.fromLTRB(14, 6, 4, 6),
                  decoration: BoxDecoration(
                    color: Dn.goldSoft,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: const Color(0x59F5B544)),
                  ),
                  child: Row(
                    children: [
                      const BkIcon(BkIcons.update, size: 20, color: Dn.gold),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'Bookly ${update.version} is out. You have $appVersion.',
                          style: sans(13, weight: FontWeight.w600, color: Dn.text, height: 1.35),
                        ),
                      ),
                      PillButton(label: 'Update', height: 40, expand: false, fontSize: 13, onTap: () => installUpdate(update)),
                      RoundButton(BkIcons.x, label: 'Dismiss', iconSize: 18, onTap: () => setState(() => _dismissed = true)),
                    ],
                  ),
                ),
              ),
            ),
    );
  }
}

/// Hands the new APK to the phone: the browser downloads it and Android offers to install it.
Future<void> installUpdate(AppUpdate update) => launchUrl(Uri.parse(update.downloadUrl), mode: LaunchMode.externalApplication);
