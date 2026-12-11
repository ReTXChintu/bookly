import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export const DATA_DIR = process.env.BOOKLY_DATA_DIR ?? path.join(process.cwd(), "data");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS books (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  subtitle        TEXT,
  authors         TEXT NOT NULL DEFAULT '[]',
  description     TEXT,
  cover_url       TEXT,
  published       TEXT,
  page_count      INTEGER,
  categories      TEXT NOT NULL DEFAULT '[]',
  isbn13          TEXT,
  google_id       TEXT,
  openlibrary_key TEXT,
  ratings         TEXT NOT NULL DEFAULT '{}',
  enriched        INTEGER NOT NULL DEFAULT 0,
  fetched_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shelf (
  book_id          TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  status           TEXT NOT NULL,
  owned            INTEGER NOT NULL DEFAULT 0,
  my_rating        INTEGER,
  notes            TEXT,
  progress         REAL NOT NULL DEFAULT 0,
  progress_at      TEXT,
  play_position    TEXT,
  play_position_at TEXT,
  added_at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suggestions (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  body      TEXT NOT NULL,
  signature TEXT NOT NULL,
  built_at  TEXT NOT NULL
);

-- "Not interested" (hide) and "More like this" (more) on suggested books.
CREATE TABLE IF NOT EXISTS feed_feedback (
  book_id    TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  author     TEXT,
  created_at TEXT NOT NULL
);

-- Books like a given book (subjects, author, ranked matches), for the feed and "Similar books".
CREATE TABLE IF NOT EXISTS similar (
  book_id    TEXT PRIMARY KEY,
  body       TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

-- Other worked-out feeds, such as one genre's row.
CREATE TABLE IF NOT EXISTS feed_cache (
  key       TEXT PRIMARY KEY,
  body      TEXT NOT NULL,
  signature TEXT NOT NULL,
  built_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS opinions (
  book_id    TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS digests (
  book_id    TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  model      TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audio_jobs (
  book_id    TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  model      TEXT NOT NULL,
  state      TEXT NOT NULL,
  error      TEXT,
  manifest   TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audio_tracks (
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  idx     INTEGER NOT NULL,
  title   TEXT NOT NULL,
  seconds REAL NOT NULL,
  chars   INTEGER NOT NULL,
  file    TEXT NOT NULL,
  PRIMARY KEY (book_id, idx)
);

CREATE TABLE IF NOT EXISTS listening (
  book_id    TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  track      INTEGER NOT NULL,
  position   REAL NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL,
  ok      INTEGER NOT NULL,
  summary TEXT NOT NULL
);
`;

// Kept on globalThis so dev-mode module reloads reuse one connection.
const holder = globalThis as unknown as { booklyDb?: Database.Database; booklySchema?: string };

export function db(): Database.Database {
  if (!holder.booklyDb) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const conn = new Database(path.join(DATA_DIR, "bookly.db"));
    conn.pragma("journal_mode = WAL");
    conn.pragma("foreign_keys = ON");
    holder.booklyDb = conn;
  }
  // Every statement is "IF NOT EXISTS", so this also adds a table that was written
  // into the schema while a dev server kept its connection open.
  if (holder.booklySchema !== SCHEMA) {
    holder.booklyDb.exec(SCHEMA);
    holder.booklySchema = SCHEMA;
  }
  return holder.booklyDb;
}

export function getSetting(key: string): string | undefined {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value;
}

export function setSetting(key: string, value: string): void {
  db()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, value);
}

export function deleteSetting(key: string): void {
  db().prepare("DELETE FROM settings WHERE key = ?").run(key);
}
