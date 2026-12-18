import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_web_auth_2/flutter_web_auth_2.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'config.dart';

/// The sign-in to the Bookly server, which is fixed when the app is built (see config.dart).
class Session extends ChangeNotifier {
  static const _serverKey = 'server';
  static const _tokenKey = 'token';
  static const _methodKey = 'signin:method';
  static final _server = normaliseServer(apiBaseUrl);
  final _secrets = const FlutterSecureStorage();

  Api? api;
  String server = '';
  bool ready = false;

  /// How this phone signed in: "google" or "password" (null for a sign-in kept from before this was noted).
  String? method;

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
    method = prefs.getString(_methodKey);
    ready = true;
    notifyListeners();
  }

  /// Throws [ApiException] with a message for the sign-in screen.
  Future<void> signIn(String password) async {
    final url = _server;
    final token = await Api.login(url, password);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_serverKey, url);
    await prefs.setString(_methodKey, 'password');
    await _secrets.write(key: _tokenKey, value: token);
    method = 'password';
    server = url;
    api = Api(url, token);
    notifyListeners();
  }

  static const _googleErrors = {
    'not-set-up': 'Google sign-in is not set up yet. Sign in with your password, then link your Google account in Admin on the website.',
    'other-account': 'That Google account is not the one linked to this Bookly. Choose the linked account, or use your password.',
    'denied': 'Google sign-in was cancelled.',
    'state': 'That Google sign-in took too long. Try again.',
    'failed': 'Google did not accept the sign-in. Try again, or use your password.',
  };

  /// Opens Google in a browser tab. The server checks it is the linked account and sends the tab
  /// back to bookly://auth with a one-use code, traded here for the sign-in.
  Future<void> signInWithGoogle() async {
    final String result;
    try {
      result = await FlutterWebAuth2.authenticate(url: '$_server/api/auth/google/start?mode=app', callbackUrlScheme: 'bookly');
    } on PlatformException catch (e) {
      if (e.code == 'CANCELED') throw ApiException('Google sign-in was cancelled.');
      throw ApiException('Could not open Google sign-in.');
    }
    final back = Uri.parse(result);
    final error = back.queryParameters['error'];
    if (error != null) throw ApiException(_googleErrors[error] ?? 'Google sign-in did not finish. Try again.');
    final code = back.queryParameters['code'];
    if (code == null) throw ApiException('Google sign-in did not finish. Try again.');
    final token = await Api.googleCode(_server, code);
    await _secrets.write(key: _tokenKey, value: token);
    await (await SharedPreferences.getInstance()).setString(_methodKey, 'google');
    method = 'google';
    api = Api(_server, token);
    notifyListeners();
  }

  Future<void> signOut() async {
    await _secrets.delete(key: _tokenKey);
    api = null;
    notifyListeners();
  }
}
