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

## Deploy

Production runs on the main server the way the other projects there do: a git
checkout at `/opt/var/bookly`, built on the server and run by PM2, reached
directly at `https://book-ly.duckdns.org:50006`.

- `apps/web/server.mjs` serves HTTPS itself (Next's own server cannot) with the
  Let's Encrypt certificate for the host name, and reloads it when it is renewed.
- `ecosystem.config.cjs` defines the one PM2 process. Settings come from the
  root `.env` on the server; `.env.example` lists them.
- The database, EPUBs and audio live in `BOOKLY_DATA_DIR`, outside the
  checkout, so a deploy never touches them.
- `scripts/deploy.sh <tag>` does a deploy: checkout, `pnpm install`,
  `pnpm build`, PM2 reload, health check.
- Pushing a tag `v*` runs `.github/workflows/deploy.yml`, which checks the build
  and then runs that script on the server over SSH.

The server needs SSH access to the narration computer (host `mac-mini` in its
SSH config) to narrate new books; without it, books already narrated still play.

## Mobile app

```bash
cd apps/mobile
flutter build apk --release     # build/app/outputs/flutter-apk/app-release.apk
```

A built copy is kept at `dist/Bookly-android.apk`.

Install the APK, then sign in with the address of the computer running the web
app (for example `192.168.1.20:3000`) and your Bookly password. The phone must
be able to reach that computer: same Wi-Fi, or Tailscale. If it cannot connect,
allow inbound TCP port 3000 in that computer's firewall.

The app's API client has a test that runs against a live server. It changes
shelf data (status, rating, notes) for The Alchemist, so point it at a throwaway
copy of the web app, not your real one:

```bash
# in apps/web/:  BOOKLY_DATA_DIR=/tmp/bookly-test pnpm exec next start -p 3001
BOOKLY_TEST_URL=http://localhost:3001 BOOKLY_TEST_PASSWORD=... flutter test
```
