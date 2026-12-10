import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'config.dart';

/// The sign-in to the Bookly server, which is fixed when the app is built (see config.dart).
class Session extends ChangeNotifier {
  static const _serverKey = 'server';
  static const _tokenKey = 'token';
  static final _server = normaliseServer(apiBaseUrl);
  final _secrets = const FlutterSecureStorage();

  Api? api;
  String server = '';
  bool ready = false;

  bool get signedIn => api != null;

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    server = _server;
    // A sign-in kept from a build that pointed at another server is no use here.
    if (prefs.getString(_serverKey) != server) {
      await _secrets.delete(key: _tokenKey);
      await prefs.setString(_serverKey, server);
    }
    final token = await _secrets.read(key: _tokenKey);
    if (token != null) api = Api(server, token);
    ready = true;
    notifyListeners();
  }

  /// Throws [ApiException] with a message for the sign-in screen.
  Future<void> signIn(String password) async {
    final url = _server;
    final token = await Api.login(url, password);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_serverKey, url);
    await _secrets.write(key: _tokenKey, value: token);
    server = url;
    api = Api(url, token);
    notifyListeners();
  }

  Future<void> signOut() async {
    await _secrets.delete(key: _tokenKey);
    api = null;
    notifyListeners();
  }
}
