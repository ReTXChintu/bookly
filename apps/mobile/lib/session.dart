import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';

/// Which Bookly server this phone talks to, and the sign-in for it.
class Session extends ChangeNotifier {
  static const _serverKey = 'server';
  static const _tokenKey = 'token';
  final _secrets = const FlutterSecureStorage();

  Api? api;
  String server = '';
  bool ready = false;

  bool get signedIn => api != null;

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    server = prefs.getString(_serverKey) ?? '';
    final token = await _secrets.read(key: _tokenKey);
    if (server.isNotEmpty && token != null) api = Api(server, token);
    ready = true;
    notifyListeners();
  }

  /// Throws [ApiException] with a message for the sign-in screen.
  Future<void> signIn(String address, String password) async {
    final url = normaliseServer(address);
    final token = await Api.login(url, password);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_serverKey, url);
    await _secrets.write(key: _tokenKey, value: token);
    server = url;
    api = Api(url, token);
    notifyListeners();
  }

  /// Keeps the server address, so signing back in only needs the password.
  Future<void> signOut() async {
    await _secrets.delete(key: _tokenKey);
    api = null;
    notifyListeners();
  }
}
