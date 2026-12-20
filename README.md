# Bookly

A personal app for finding books, seeing what readers think of them, keeping
shelves, and listening to the few books you own as audiobooks.

## Layout

```
bookly/
  apps/
    web/          web app and admin panel (Next.js, SQLite); its data is in apps/web/data/
    mobile/       Android/iOS app (Flutter)
  services/
    tts/          narration scripts, copied to the Mac mini and run there
  books/          your own EPUB files
  dist/           built artefacts (Bookly-android.apk)
  package.json, pnpm-workspace.yaml, pnpm-lock.yaml
```

| Folder | What it is |
|---|---|
| `apps/web/` | The web app and admin panel (Next.js, SQLite). Also the server the mobile app talks to. |
| `apps/mobile/` | The Android/iOS app (Flutter). |
| `services/tts/` | The narration job that runs on the Mac mini (Kokoro voices, or Chatterbox). |
| `books/` | EPUB files you own, kept here to upload for narration. |
| `dist/` | Built artefacts, such as the Android APK. |

The root is a pnpm workspace with one package, `apps/web`. The root scripts
(`pnpm dev`, `pnpm build`, `pnpm start`, `pnpm lint`) run the web app's scripts,
so there is no need to `cd` into it. `apps/web/data/`, `books/` and `dist/` are
in `.gitignore`.

## Run the web app

From the root folder:

```bash
pnpm install
pnpm build
pnpm start          # http://localhost:3000
```

The first visit asks you to create a password. Everything is stored in
`apps/web/data/` (database, uploaded EPUBs, audio). Back that folder up; delete
it to start over.

Set these in **Admin**, all optional:

- **Google Books API key**: without one, Google's shared anonymous quota is often used up and search falls back to Open Library alone.
- **Claude API key**: enables the review digest on each book.
- **Google OAuth client**: enables Play Books import and reading-progress sync. Admin lists the steps.

## Narrate a book

1. Find the book in search and open its page.
2. Under **Audiobook**, upload its EPUB and choose a voice.

Voices:

| Voice | What it is | Time for a 200-page novel |
|---|---|---|
| **Heart** (default) | Kokoro, American woman | about 45 minutes |
| **Emma** | Kokoro, British woman | about 45 minutes |
| Chatterbox | more dramatic, less even | 7 to 8 hours |
| Chatterbox Turbo | flatter | 5 to 6 hours |

To change the voice of a book that is already narrated, use **Narrate again in
another voice** on its page: the EPUB is kept, so there is nothing to upload.

The web app copies the EPUB to the narration computer over SSH (host name
`mac-mini` by default, changeable in Admin), starts `job.py` (from
`services/tts/`) there, and copies each finished track back. One book is
narrated at a time. The job keeps running on the Mac if the web app is stopped;
the app catches up when it starts again.

Only EPUB works. PDF and copy-protected (DRM) files are not supported. An EPUB
that was converted from a PDF is cleaned up before it is read: page numbers,
running headers and words split across lines or pages are repaired.

### Read-along

With Heart and Emma, every track comes with a small JSON file next to its audio
(`track-001.json`): the track's text and the second at which each sentence and
word is spoken. The players use it to show the page and highlight the sentence
being read, to scroll the page with the voice, and to jump to a sentence when it
is tapped. The mobile app downloads it with the audio, so read-along works
offline. Chatterbox gives no word timings, so its sentence times are estimates.

### Setting up a narration computer

On a Mac with Apple Silicon:

```bash
brew install python@3.11 ffmpeg
mkdir -p ~/bookly-tts && cd ~/bookly-tts
# Heart and Emma (Kokoro):
/opt/homebrew/bin/python3.11 -m venv .venv-kokoro
.venv-kokoro/bin/pip install kokoro soundfile ebooklib beautifulsoup4
# Chatterbox, only if you want those voices too:
/opt/homebrew/bin/python3.11 -m venv .venv
.venv/bin/pip install chatterbox-tts ebooklib beautifulsoup4 soundfile "setuptools<81"
# copy services/tts/narrate.py, services/tts/job.py and services/tts/run_job.sh here, then:
chmod +x run_job.sh
```

`setuptools<81` matters for Chatterbox: without it the model fails to load with
`'NoneType' object is not callable`. `run_job.sh` picks the right environment
for the chosen voice.

The narration process restarts itself every two tracks. This is on purpose:
with Chatterbox, memory grows the longer one process runs, and a fresh process
clears it. A crash is retried up to five times, and finished tracks are never
redone.

To try a voice on a few pages without the web app:

```bash
python job.py plan book.epub                    # how the book will be split into tracks
python narrate.py book.epub --chapter 1 --max-chars 3000 --model heart --out sample
```

## Releases and deploys

Same scheme as the other projects on the main server. One version for the whole
repo: the root `package.json`, kept in step with `apps/web/package.json` and the
phone app's `apps/mobile/pubspec.yaml` by `scripts/sync-version.mjs`.

```bash
pnpm release            # asks for the next version (patch / minor / major)
pnpm release 0.2.0      # or name it
```

`release-it` (settings in `.release-it.json`, branch `main`, clean working
tree) bumps the version, commits "chore: release vX.Y.Z", tags `vX.Y.Z`, pushes,
and publishes a GitHub Release. It needs a GitHub token: `GITHUB_TOKEN=$(gh auth
token) pnpm release`.

Publishing the release runs `.github/workflows/release-deploy.yml`:

1. builds the Android APK, signed with the permanent release key, with the
   server address (`API_URL`) and version (`APP_VERSION`) baked in and
   `versionCode` derived from the version (1.2.3 becomes 10203);
2. copies it to the server as `/opt/var/bookly-data/releases/Bookly.apk`,
   served at `https://book-ly.duckdns.org:50006/Bookly.apk`;
3. runs `scripts/deploy.sh` on the server: checkout, `pnpm install`,
   `pnpm build`, PM2 reload, health check.

The phone app asks `GET /api/app-version` when it opens and shows an update
banner when the server has a newer version. `.github/workflows/ci.yml` lints
and builds on every push to `main`.

### As a container

`.github/workflows/image.yml` builds `ghcr.io/retxchintu/bookly:vX.Y.Z` for every
version tag, starts it once to check that it serves, and keeps it. The pass-port
admin panel puts a version live: one part, `web`, on port 50006 over https, page
to check `/login`, 768 MB, with `/opt/var/bookly-data` as `/data` and
`/etc/letsencrypt` read-only. Its env file needs `PORT`, `SSL_CERT_PATH` and
`SSL_KEY_PATH`. A new APK is still copied to `/opt/var/bookly-data/releases/`.

### Under PM2 (the way before the container)

On the server: a checkout at `/opt/var/bookly`, settings in its `.env` (see
`.env.example`), data in `/opt/var/bookly-data`, one PM2 process `bookly`
(`ecosystem.config.cjs`). `apps/web/server.mjs` serves HTTPS itself with the
Let's Encrypt certificate and reloads it when certbot renews it. The server needs
SSH access to the narration computer (host `mac-mini`) to narrate new books;
without it, books already narrated still play.

### Signing key

`apps/mobile/android/app/bookly-release.jks` and `apps/mobile/android/key.properties`
are not in git. The release workflow rebuilds them from repository secrets.
Every release must be signed with this key, or Android will not install the
update over the installed app. Keep an offline backup of both files.

## Mobile app

```bash
cd apps/mobile
flutter build apk --release     # build/app/outputs/flutter-apk/app-release.apk
```

A built copy is kept at `dist/Bookly-android.apk`.

Released builds talk to the server baked in at build time
(`--dart-define=API_URL=...`, default `https://book-ly.duckdns.org:50006`), so
signing in only asks for the password. Get the app from `/Bookly.apk` on the
server. For a local server, build with
`--dart-define=API_URL=http://10.0.2.2:3000` (the Android emulator) or your
computer's address.

The app's API client has a test that runs against a live server. It changes
shelf data (status, rating, notes) for The Alchemist, so point it at a throwaway
copy of the web app, not your real one:

```bash
# in apps/web/:  BOOKLY_DATA_DIR=/tmp/bookly-test pnpm exec next start -p 3001
BOOKLY_TEST_URL=http://localhost:3001 BOOKLY_TEST_PASSWORD=... flutter test
```
