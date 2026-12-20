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
// plus, if they differ from the defaults: appDir, dataDir, container.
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
const CONTAINER = setting("container", "pp-bookly-web"); // as the pass-port admin panel names it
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
  const child = run("ssh", [...SSH, host, command], { maxBuffer: 32 * 1024 * 1024, timeout: 10 * 60_000, windowsHide: true });
  // Always close ssh's input: run without a console (Bookly Narrator, the tray app), Windows' ssh
  // otherwise waits for more input after the command has finished.
  child.child.stdin.end(input ?? "");
  return (await child).stdout;
}

/** Copy between the two machines through this one (scp -3). */
async function copy(from, to) {
  const child = run("scp", [...SSH, "-3", "-q", from, to], { timeout: 30 * 60_000, windowsHide: true });
  child.child.stdin.end(); // as in ssh(): without a console, scp would wait for input that never comes
  await child;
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
  // Inside the app's container when it runs in one (its image sets BOOKLY_DATA_DIR and has the
  // driver); from the checkout when it runs under PM2.
  const command =
    `if [ "$(docker --context suite inspect ${CONTAINER} --format '{{.State.Running}}' 2>/dev/null)" = true ]; then ` +
    `docker --context suite exec -i ${CONTAINER} node -; else ` +
    `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh" >/dev/null 2>&1; nvm use 24 >/dev/null 2>&1; ` +
    `cd ${APP_DIR} && BOOKLY_DATA_DIR=${DATA_DIR} node -; fi`;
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

/** The job's state on the server; also tells the Narration page this computer is narrating. */
async function jobState(bookId) {
  return serverDb(
    `db.prepare("INSERT INTO settings (key, value) VALUES ('narrator_seen', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(input.at);
     return db.prepare("SELECT state FROM audio_jobs WHERE book_id = ?").get(input.id)?.state ?? null;`,
    { id: bookId, at: now() },
  );
}

/** Tell the Narration page this computer is running, while it waits for uploads. */
async function checkIn() {
  await serverDb(
    `db.prepare("INSERT INTO settings (key, value) VALUES ('narrator_seen', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(input.at);`,
    { at: now() },
  );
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
  const startRunner = () =>
    ssh(NARRATOR, `cd ${REMOTE_ROOT} && (nohup ./run_job.sh jobs/${id}/book.epub jobs/${id} --model ${job.model} > jobs/${id}/log.txt 2>&1 < /dev/null &)`);
  if (status.alive && status.manifest?.model === job.model) {
    log(`${title}: already narrating on ${NARRATOR}; following it`);
  } else if (!status.alive && status.manifest?.model === job.model && status.manifest.state !== "done" && job.resumed) {
    // Paused, or stopped part-way: carry on; the job reuses the chapters it already narrated.
    log(`${title}: resuming on ${NARRATOR} where it stopped`);
    await startRunner();
  } else {
    log(`${title}: copying the EPUB to ${NARRATOR} and starting the ${job.model} voice`);
    await ssh(NARRATOR, `rm -rf ${dir} && mkdir -p ${dir}`);
    await copy(`${SERVER}:${DATA_DIR}/epubs/${id}.epub`, `${NARRATOR}:${dir}/book.epub`);
    await startRunner();
  }
  await setJob(id, { state: "running", error: null });
  await ssh(SERVER, `mkdir -p ${audioDir}`);

  const have = new Set(
    await serverDb(`return db.prepare("SELECT idx FROM audio_tracks WHERE book_id = ?").all(input.id).map((r) => r.idx);`, { id }),
  );
  let lastReported = -1;
  let failures = 0;
  /** True (after stopping it on the Mac) when the book was paused or cancelled on the website. */
  const stoppedOnWebsite = async () => {
    const state = await jobState(id);
    if (state !== "cancelled" && state !== "paused" && state !== null) return false;
    // The runner, caffeinate and the narration process all name the job's EPUB (jobs/<id>/book.epub,
    // relative to bookly-tts), so this stops the lot; the chapters already narrated stay on the Mac.
    await ssh(NARRATOR, `pkill -f "jobs/${id}/book.epub"; true`);
    log(`${title}: ${state === "paused" ? "paused" : "cancelled"} on the website; stopped on ${NARRATOR}`);
    return true;
  };
  for (;;) {
   try {
    if (await stoppedOnWebsite()) return;
    status = await remoteStatus(dir);
    const manifest = status.manifest;
    if (manifest) {
      for (const track of manifest.tracks) {
        if (track.status !== "done" || track.seconds == null || have.has(track.index)) continue;
        // Copying a backlog of chapters takes a while; a pause or cancel should not wait for all of them.
        if (await stoppedOnWebsite()) return;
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
    failures = 0;
   } catch (error) {
    // A dropped connection to either machine: the narration carries on on the Mac, so wait and look again.
    failures += 1;
    if (failures > 15) throw error;
    log(`${title}: connection problem (${error instanceof Error ? error.message.split("\n").pop() || "no answer" : error}); trying again`);
   }
    await sleep(POLL_MS);
  }
}

async function waiting() {
  return serverDb(
    `return db.prepare("SELECT j.book_id, j.model, j.state, j.manifest IS NOT NULL AS resumed, b.title FROM audio_jobs j " +
                       "LEFT JOIN books b ON b.id = j.book_id WHERE j.state IN ('queued', 'running') " +
                       "ORDER BY CASE j.state WHEN 'running' THEN 0 ELSE 1 END, j.created_at").all();`,
  );
}

/**
 * Books paused or cancelled on the website while this was not running may still be narrating on
 * the Mac; stop them, keeping what is done.
 */
async function stopAbandoned() {
  const ids = await serverDb(
    `return db.prepare("SELECT book_id FROM audio_jobs WHERE state IN ('paused', 'cancelled') AND updated_at > ?").all(input.since).map((r) => r.book_id);`,
    { since: new Date(Date.now() - 7 * 86_400_000).toISOString() },
  );
  for (const id of ids.map(safeId)) {
    const out = await ssh(NARRATOR, `pgrep -f "jobs/${id}/book.epub" >/dev/null && pkill -f "jobs/${id}/book.epub" && echo stopped; true`);
    if (out.includes("stopped")) log(`${id}: paused or cancelled on the website; stopped on ${NARRATOR}`);
  }
}

async function main() {
  log(`Server ${SERVER.replace(/@.*/, "@…")}, narrating on ${NARRATOR}${WATCH ? ", watching for new uploads" : ""}`);
  // Tell the studio every minute that this computer is still relaying, also during a long copy or
  // narration (otherwise it only hears from us between books and shows the relay as off).
  if (WATCH) setInterval(() => void checkIn().catch(() => undefined), 60_000).unref();
  const mode = await serverDb(`return db.prepare("SELECT value FROM settings WHERE key = 'tts_host'").get()?.value ?? null;`);
  if (mode !== "laptop") {
    console.error(`The server's narration host is "${mode ?? "mac-mini"}", not "laptop". Set it to laptop in Admin first, so the server stops trying to narrate by itself.`);
    process.exit(1);
  }
  for (;;) {
    await checkIn();
    await stopAbandoned().catch(() => undefined);
    const jobs = await waiting();
    if (jobs.length === 0) {
      if (!WATCH) {
        log("Nothing waiting. Upload an EPUB on a book's page, then run this again (or use --watch).");
        return;
      }
      await sleep(60_000);
      continue;
    }
    // One at a time, in the order of the queue on the Narration page; look again after each, since
    // the reader may have reordered, paused or added books meanwhile.
    for (const job of jobs.slice(0, 1)) {
      try {
        await narrate(job);
      } catch (error) {
        log(`${job.title ?? job.book_id}: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
        // Usually a dropped connection. Stop here, or with --watch try again in a minute.
        if (!WATCH) {
          process.exitCode = 1;
          return;
        }
        await sleep(60_000);
      }
    }
    if (!WATCH && (await waiting()).length === 0) return;
  }
}

await main();
