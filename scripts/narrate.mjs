#!/usr/bin/env node
// Narrates uploaded books from this computer, for a Bookly server that cannot reach the narration
// computer itself (narration host set to "laptop" in Admin).
//
//   pnpm narrate            narrate every book waiting on the server, then stop
//   pnpm narrate --watch    keep going: look for new uploads every minute
//
// For each waiting book it copies the EPUB from the server to the narration computer, starts the
// job there (services/tts/run_job.sh), and as each track finishes copies its audio and timings to
// the server and records them, exactly as the server would. Files pass through this computer;
// neither machine needs access to the other. This computer must stay on and connected until the
// book is done (Heart and Emma: about half an hour for a novel). Stopping with Ctrl+C is safe:
// the narration carries on on the Mac, and running this again picks it up where it is.
//
// Settings: scripts/narrate.local.json (not in git), or the same names as environment variables:
//   { "server": "root@<server address>", "narrator": "mac-mini" }
// plus, if they differ from the defaults: appDir, dataDir.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const local = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(here, "narrate.local.json"), "utf8"));
  } catch {
    return {};
  }
})();
const setting = (name, fallback) => process.env[`BOOKLY_${name.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`] || local[name] || fallback;

const SERVER = setting("server");
const NARRATOR = setting("narrator", "mac-mini");
const APP_DIR = setting("appDir", "/opt/var/bookly/apps/web");
const DATA_DIR = setting("dataDir", "/opt/var/bookly-data");
const REMOTE_ROOT = "bookly-tts"; // on the narration computer, in the home folder (see README)
const WATCH = process.argv.includes("--watch");
const POLL_MS = 20_000;
const SSH = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30"];

if (!SERVER) {
  console.error('Set the server first: scripts/narrate.local.json with { "server": "root@<address>" }, or BOOKLY_SERVER.');
  process.exit(1);
}

const log = (message) => console.log(`${new Date().toLocaleTimeString()}  ${message}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const safeId = (id) => {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`Unexpected book id ${id}`);
  return id;
};

async function ssh(host, command, input) {
  const child = run("ssh", [...SSH, host, command], { maxBuffer: 32 * 1024 * 1024, timeout: 10 * 60_000 });
  if (input !== undefined) {
    child.child.stdin.end(input);
  }
  return (await child).stdout;
}

/** Copy between the two machines through this one (scp -3). */
async function copy(from, to) {
  await run("scp", [...SSH, "-3", "-q", from, to], { timeout: 30 * 60_000 });
}

/**
 * Runs a small script against the server's database with the app's own SQLite driver. `body` is
 * the inside of a function of (db, input); its return value comes back as JSON.
 */
async function serverDb(body, input = {}) {
  const script = `
    const Database = require("better-sqlite3");
    const db = new Database(require("node:path").join(process.env.BOOKLY_DATA_DIR, "bookly.db"));
    db.pragma("busy_timeout = 10000");
    const input = ${JSON.stringify(input)};
    const result = (function (db, input) { ${body} })(db, input);
    db.close();
    process.stdout.write(JSON.stringify(result ?? null));
  `;
  const command =
    `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh" >/dev/null 2>&1; nvm use 24 >/dev/null 2>&1; ` +
    `cd ${APP_DIR} && BOOKLY_DATA_DIR=${DATA_DIR} node -`;
  const out = await ssh(SERVER, command, script);
  return JSON.parse(out || "null");
}

const now = () => new Date().toISOString();

async function setJob(bookId, fields) {
  await serverDb(
    `const sets = Object.keys(input.fields).map((k) => k + " = @" + k).join(", ");
     db.prepare("UPDATE audio_jobs SET " + sets + ", updated_at = @at WHERE book_id = @id").run({ ...input.fields, at: input.at, id: input.id });`,
    { id: bookId, fields, at: now() },
  );
}

async function jobState(bookId) {
  return serverDb(`return db.prepare("SELECT state FROM audio_jobs WHERE book_id = ?").get(input.id)?.state ?? null;`, { id: bookId });
}

/** The narration status on the Mac: its manifest (or null) and whether the runner is alive. */
async function remoteStatus(dir) {
  const out = await ssh(
    NARRATOR,
    `cat ${dir}/manifest.json 2>/dev/null; echo; echo ---RUNNER---; ` +
      `(kill -0 $(cat ${dir}/runner.pid 2>/dev/null) 2>/dev/null && echo alive || echo stopped)`,
  );
  const [manifestText, runner] = out.split("---RUNNER---").map((part) => part.trim());
  return { manifestText: manifestText || null, manifest: manifestText ? JSON.parse(manifestText) : null, alive: runner === "alive" };
}

async function narrate(job) {
  const id = safeId(job.book_id);
  const dir = `${REMOTE_ROOT}/jobs/${id}`;
  const audioDir = `${DATA_DIR}/audio/${id}`;
  const title = job.title ?? id;

  // Already running on the Mac (this script was stopped and started again)? Then just follow it.
  let status = await remoteStatus(dir).catch(() => ({ manifest: null, alive: false }));
  if (!status.alive || status.manifest?.model !== job.model) {
    log(`${title}: copying the EPUB to ${NARRATOR} and starting the ${job.model} voice`);
    await ssh(NARRATOR, `rm -rf ${dir} && mkdir -p ${dir}`);
    await copy(`${SERVER}:${DATA_DIR}/epubs/${id}.epub`, `${NARRATOR}:${dir}/book.epub`);
    await ssh(
      NARRATOR,
      `cd ${REMOTE_ROOT} && (nohup ./run_job.sh jobs/${id}/book.epub jobs/${id} --model ${job.model} > jobs/${id}/log.txt 2>&1 < /dev/null &)`,
    );
  } else {
    log(`${title}: already narrating on ${NARRATOR}; following it`);
  }
  await setJob(id, { state: "running", error: null });
  await ssh(SERVER, `mkdir -p ${audioDir}`);

  const have = new Set(
    await serverDb(`return db.prepare("SELECT idx FROM audio_tracks WHERE book_id = ?").all(input.id).map((r) => r.idx);`, { id }),
  );
  let lastReported = -1;
  for (;;) {
    if ((await jobState(id)) === "cancelled") {
      await ssh(NARRATOR, `kill $(cat ${dir}/runner.pid 2>/dev/null) 2>/dev/null; pkill -f "job.py run ${dir}/"; true`);
      log(`${title}: cancelled on the website; stopped on ${NARRATOR}`);
      return;
    }
    status = await remoteStatus(dir);
    const manifest = status.manifest;
    if (manifest) {
      for (const track of manifest.tracks) {
        if (track.status !== "done" || track.seconds == null || have.has(track.index)) continue;
        // The timings first: a track is only listed once both of its files are in place.
        for (const name of track.text ? [track.text, track.file] : [track.file]) {
          await copy(`${NARRATOR}:${dir}/${name}`, `${SERVER}:${audioDir}/${name}.part`);
          await ssh(SERVER, `mv -f ${audioDir}/${name}.part ${audioDir}/${name}`);
        }
        await serverDb(
          `db.prepare("INSERT OR REPLACE INTO audio_tracks (book_id, idx, title, seconds, chars, file) VALUES (?, ?, ?, ?, ?, ?)")
             .run(input.id, input.t.index, input.t.title, input.t.seconds, input.t.chars, input.t.file);`,
          { id, t: track },
        );
        have.add(track.index);
      }
      await setJob(id, { manifest: status.manifestText });
      const total = manifest.tracks.reduce((n, t) => n + t.chars, 0);
      const done = manifest.tracks.reduce((n, t) => n + t.done_chars, 0);
      const percent = total ? Math.floor((done / total) * 100) : 0;
      if (percent !== lastReported) {
        log(`${title}: ${percent}%, ${have.size} of ${manifest.tracks.length} chapters on the server`);
        lastReported = percent;
      }
      if (manifest.state === "done" && manifest.tracks.every((t) => have.has(t.index))) {
        await setJob(id, { state: "done", error: null });
        log(`${title}: done, ${have.size} chapters ready to play`);
        return;
      }
    }
    if (!status.alive && manifest?.state !== "done") {
      const error = manifest?.error ?? "The narration stopped on the narration computer before it finished.";
      await setJob(id, { state: "failed", error });
      log(`${title}: failed: ${error}`);
      return;
    }
    await sleep(POLL_MS);
  }
}

async function waiting() {
  return serverDb(
    `return db.prepare("SELECT j.book_id, j.model, j.state, b.title FROM audio_jobs j LEFT JOIN books b ON b.id = j.book_id " +
                       "WHERE j.state IN ('queued', 'running') ORDER BY j.created_at").all();`,
  );
}

async function main() {
  log(`Server ${SERVER.replace(/@.*/, "@…")}, narrating on ${NARRATOR}${WATCH ? ", watching for new uploads" : ""}`);
  const mode = await serverDb(`return db.prepare("SELECT value FROM settings WHERE key = 'tts_host'").get()?.value ?? null;`);
  if (mode !== "laptop") {
    console.error(`The server's narration host is "${mode ?? "mac-mini"}", not "laptop". Set it to laptop in Admin first, so the server stops trying to narrate by itself.`);
    process.exit(1);
  }
  for (;;) {
    const jobs = await waiting();
    if (jobs.length === 0) {
      if (!WATCH) {
        log("Nothing waiting. Upload an EPUB on a book's page, then run this again (or use --watch).");
        return;
      }
      await sleep(60_000);
      continue;
    }
    for (const job of jobs) {
      try {
        await narrate(job);
      } catch (error) {
        log(`${job.title ?? job.book_id}: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
        if (!WATCH) process.exitCode = 1;
      }
    }
    if (!WATCH) return;
  }
}

await main();
