// Settings baked into the app when it is built, with `--dart-define`. The release workflow
// (.github/workflows/release-deploy.yml) passes both.

/// The Bookly server. Override for a local server, e.g. from the Android emulator:
/// `flutter run --dart-define=API_URL=http://10.0.2.2:3000`.
const apiBaseUrl = String.fromEnvironment('API_URL', defaultValue: 'https://book-ly.duckdns.org:50006');

/// This build's version, from pubspec.yaml (kept in step with the web app by `pnpm release`).
/// "dev" for anything not built by the release workflow, which never shows an update banner.
const appVersion = String.fromEnvironment('APP_VERSION', defaultValue: 'dev');
