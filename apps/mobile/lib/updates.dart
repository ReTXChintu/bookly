import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';

import 'config.dart';
import 'theme.dart';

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

/// "Bookly 0.2.0 is out": shown at the top of the home screen when the server has a newer build.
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
    if (update == null || _dismissed) return const SizedBox.shrink();
    final c = Bk.of(context);
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 4, 16, 10),
      padding: const EdgeInsets.fromLTRB(14, 6, 4, 6),
      decoration: BoxDecoration(
        color: c.accent.withValues(alpha: 0.12),
        border: Border.all(color: c.accent.withValues(alpha: 0.35)),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text('Bookly ${update.version} is out. You have $appVersion.', style: sans(14, color: c.text, height: 1.35)),
          ),
          TextButton(
            style: TextButton.styleFrom(foregroundColor: c.accent, minimumSize: const Size(44, 44), textStyle: sans(14, weight: FontWeight.w600)),
            onPressed: () => launchUrl(Uri.parse(update.downloadUrl), mode: LaunchMode.externalApplication),
            child: const Text('Download'),
          ),
          IconButton(
            tooltip: 'Dismiss',
            icon: Icon(Icons.close, size: 18, color: c.muted),
            onPressed: () => setState(() => _dismissed = true),
          ),
        ],
      ),
    );
  }
}
