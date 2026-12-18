import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { getShelfEntry, setProgress, setStatus } from "./books";
import { DATA_DIR, db, getSetting } from "./db";

/**
 * Audiobooks are narrated on another machine (the Mac mini) by services/tts/job.py.
 * This module copies the EPUB there over SSH, starts the job, and from then on
 * only reads the job's manifest.json and copies finished tracks back. The job
 * keeps running on its own if this app is stopped.
 */

const exec = promisify(execFile);
const REMOTE_ROOT = "bookly-tts";
const SSH_OPTIONS = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15"];
/** The narrators a book can be read by. The ids are what services/tts/job.py takes as --model. */
export const VOICES = [
  { id: "heart", label: "Heart (American woman)" },
  { id: "emma", label: "Emma (British woman)" },
  { id: "original", label: "Chatterbox (more dramatic, takes hours)" },
  { id: "turbo", label: "Chatterbox Turbo (flatter, takes hours)" },
] as const;
export type TtsModel = (typeof VOICES)[number]["id"];
export const DEFAULT_VOICE: TtsModel = "heart";

export function isVoice(value: unknown): value is TtsModel {
  return VOICES.some((voice) => voice.id === value);
}

/** Rough narration speed in characters of text per second, used only to guess the time left. */
const CHARS_PER_SECOND: Record<TtsModel, number> = { heart: 130, emma: 130, turbo: 10, original: 8 };
/** "paused": stopped by the reader part-way; resuming keeps the chapters already narrated. */
export type JobState = "queued" | "running" | "paused" | "done" | "failed" | "cancelled";

type RemoteTrack = {
  index: number;
  title: string;
  chars: number;
  done_chars: number;
  file: string;
  /** The track's text with the time each sentence and word is spoken (jobs from before read-along have none). */
  text?: string;
  seconds: number | null;
  status: "pending" | "running" | "done";
};
type Manifest = { state: "running" | "done" | "failed"; error: string | null; updated_at?: string; tracks: RemoteTrack[] };
type JobRow = { book_id: string; model: TtsModel; state: JobState; error: string | null; manifest: string | null };

export type Track = {
  index: number;
  title: string;
  seconds: number;
  chars: number;
  file: string;
  hasText: boolean;
  /** Changes when the track is narrated again, so players and downloads know their copy is stale. */
  version: number;
};

function host(): string {
  return getSetting("tts_host") ?? "mac-mini";
}

/**
 * Narration host "laptop": this server never contacts a narration machine. Uploaded books wait
 * as queued until `pnpm narrate` on the owner's laptop picks them up, narrates them on the Mac and
 * brings the tracks here (scripts/narrate.mjs). For a server that cannot reach the Mac itself.
 */
export function narratedFromLaptop(): boolean {
  return host() === "laptop";
}

/** Book ids go into shell commands and file paths, so only plain ids are accepted. */
function safeId(bookId: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(bookId)) throw new Error("Unexpected book id");
  return bookId;
}

const remoteDir = (bookId: string) => `${REMOTE_ROOT}/jobs/${safeId(bookId)}`;
const audioDir = (bookId: string) => path.join(DATA_DIR, "audio", safeId(bookId));
export const epubPath = (bookId: string) => path.join(DATA_DIR, "epubs", `${safeId(bookId)}.epub`);

async function ssh(command: string): Promise<string> {
  const { stdout } = await exec("ssh", [...SSH_OPTIONS, host(), command], { maxBuffer: 16 * 1024 * 1024, timeout: 120_000 });
  return stdout;
}

/**
 * Local paths are given relative to `cwd`, because scp reads a Windows drive
 * letter ("D:\...") as a host name.
 */
async function scp(cwd: string, from: string, to: string): Promise<void> {
  await exec("scp", [...SSH_OPTIONS, "-q", from, to], { cwd, timeout: 15 * 60_000 });
}

// --- jobs ------------------------------------------------------------------

function jobRow(bookId: string): JobRow | undefined {
  return db().prepare("SELECT * FROM audio_jobs WHERE book_id = ?").get(bookId) as JobRow | undefined;
}

function setJob(bookId: string, fields: Partial<Pick<JobRow, "state" | "error" | "manifest">>): void {
  const current = jobRow(bookId);
  if (!current) return;
  const next = { ...current, ...fields };
  db()
    .prepare("UPDATE audio_jobs SET state = ?, error = ?, manifest = ?, updated_at = ? WHERE book_id = ?")
    .run(next.state, next.error, next.manifest, new Date().toISOString(), bookId);
}

/** Save an uploaded EPUB and queue it for narration, replacing any earlier audio for the book. */
export function createJob(bookId: string, epub: Buffer, model: TtsModel): void {
  fs.mkdirSync(path.dirname(epubPath(bookId)), { recursive: true });
  fs.writeFileSync(epubPath(bookId), epub);
  removeLocalAudio(bookId);
  const now = new Date().toISOString();
  db()
    .prepare(
      `INSERT INTO audio_jobs (book_id, model, state, created_at, updated_at) VALUES (?, ?, 'queued', ?, ?)
       ON CONFLICT(book_id) DO UPDATE SET model = excluded.model, state = 'queued', error = NULL, manifest = NULL, updated_at = excluded.updated_at`,
    )
    .run(bookId, model, now, now);
  if (!getShelfEntry(bookId)) setStatus(bookId, "library");
  void pump();
}

/** True when the book's EPUB is kept here, so it can be narrated again without another upload. */
export function hasEpub(bookId: string): boolean {
  return fs.existsSync(epubPath(bookId));
}

/** Narrate the book again from the EPUB already uploaded, for example in another voice. */
export function renarrate(bookId: string, model: TtsModel): void {
  const job = jobRow(bookId);
  if (job && (job.state === "queued" || job.state === "running" || job.state === "paused")) return;
  if (!hasEpub(bookId)) return;
  createJob(bookId, fs.readFileSync(epubPath(bookId)), model);
}

function removeLocalAudio(bookId: string): void {
  db().prepare("DELETE FROM audio_tracks WHERE book_id = ?").run(bookId);
  db().prepare("DELETE FROM listening WHERE book_id = ?").run(bookId);
  fs.rmSync(audioDir(bookId), { recursive: true, force: true });
}

async function stopRemote(bookId: string): Promise<void> {
  // From the laptop, the narration script sees the job cancelled and stops it on the Mac itself.
  if (narratedFromLaptop()) return;
  // The runner, caffeinate and the narration process all name the job's EPUB as jobs/<id>/book.epub
  // (relative to the TTS folder), so this stops the lot. The chapters already narrated stay.
  await ssh(`pkill -f "jobs/${safeId(bookId)}/book.epub" ; true`);
}

// --- the reader's control: pause, resume, order -------------------------------------

/** Stop narrating for now; the chapters already done stay, and resuming carries on from there. */
export async function pauseJob(bookId: string): Promise<void> {
  const job = jobRow(bookId);
  if (!job || (job.state !== "queued" && job.state !== "running")) return;
  if (job.state === "running") await stopRemote(bookId);
  setJob(bookId, { state: "paused", error: null });
}

export function resumeJob(bookId: string): void {
  const job = jobRow(bookId);
  if (job?.state !== "paused" && job?.state !== "failed") return;
  setJob(bookId, { state: "queued", error: null });
  void pump();
}

/**
 * Move a waiting book up or down the queue. The queue is in the order books were added
 * (created_at), so moving swaps that time with the neighbour's.
 */
export function moveJob(bookId: string, direction: -1 | 1): void {
  const waiting = db()
    .prepare("SELECT book_id, created_at FROM audio_jobs WHERE state IN ('queued', 'paused') ORDER BY created_at")
    .all() as { book_id: string; created_at: string }[];
  const at = waiting.findIndex((job) => job.book_id === bookId);
  const other = waiting[at + direction];
  if (at < 0 || !other) return;
  const swap = db().prepare("UPDATE audio_jobs SET created_at = ? WHERE book_id = ?");
  db().transaction(() => {
    swap.run(other.created_at, bookId);
    swap.run(waiting[at].created_at, other.book_id);
  })();
}

/** Narrate a book again from its kept EPUB (or for the first time, if only the EPUB was uploaded). */
export function queueFromEpub(bookId: string, model: TtsModel): void {
  renarrate(bookId, model);
}

export async function cancelJob(bookId: string): Promise<void> {
  const job = jobRow(bookId);
  if (!job || (job.state !== "queued" && job.state !== "running" && job.state !== "paused")) return;
  if (job.state === "running") await stopRemote(bookId);
  setJob(bookId, { state: "cancelled", error: null });
}

/** Remove a book's audio everywhere: here and on the narration machine. */
export async function deleteAudio(bookId: string): Promise<void> {
  const job = jobRow(bookId);
  if (job?.state === "running") await stopRemote(bookId);
  if (!narratedFromLaptop()) await ssh(`rm -rf ${remoteDir(bookId)}`).catch(() => undefined); // best effort; the Mac may be off
  removeLocalAudio(bookId);
  db().prepare("DELETE FROM audio_jobs WHERE book_id = ?").run(bookId);
  fs.rmSync(epubPath(bookId), { force: true });
}

/** Remove a book's narrated audio but keep its EPUB, so it can be narrated again without a new upload. */
export async function removeAudio(bookId: string): Promise<void> {
  const job = jobRow(bookId);
  if (job?.state === "running") await stopRemote(bookId);
  if (!narratedFromLaptop()) await ssh(`rm -rf ${remoteDir(bookId)}`).catch(() => undefined); // best effort; the Mac may be off
  removeLocalAudio(bookId);
  db().prepare("DELETE FROM audio_jobs WHERE book_id = ?").run(bookId);
}

async function start(job: JobRow): Promise<void> {
  const dir = remoteDir(job.book_id);
  // A resumed job (it has a manifest) keeps its folder, so the chapters already narrated are reused.
  if (!job.manifest) {
    await ssh(`rm -rf ${dir} && mkdir -p ${dir}`);
    await scp(path.dirname(epubPath(job.book_id)), path.basename(epubPath(job.book_id)), `${host()}:${dir}/book.epub`);
  }
  // nohup + background: the job outlives this SSH session and this app.
  await ssh(
    `cd ${REMOTE_ROOT} && (nohup ./run_job.sh jobs/${job.book_id}/book.epub jobs/${job.book_id} --model ${job.model} > jobs/${job.book_id}/log.txt 2>&1 < /dev/null &)`,
  );
  setJob(job.book_id, { state: "running", error: null });
}

/** Read the job's progress from the narration machine and copy over any newly finished tracks. */
async function refresh(job: JobRow): Promise<void> {
  const dir = remoteDir(job.book_id);
  // Every path is relative to the home directory; no `cd`, so they all mean the same place.
  const output = await ssh(
    `cat ${dir}/manifest.json 2>/dev/null; echo; echo ---RUNNER---; ` +
      `(kill -0 $(cat ${dir}/runner.pid 2>/dev/null) 2>/dev/null && echo alive || echo stopped)`,
  );
  const [manifestText, runner] = output.split("---RUNNER---").map((part) => part.trim());
  if (!manifestText) {
    // Started moments ago and not written yet, or the job folder is gone.
    if (runner !== "alive") setJob(job.book_id, { state: "failed", error: "The narration job is not running on the Mac." });
    return;
  }
  const manifest = JSON.parse(manifestText) as Manifest;

  const have = new Set(listTracks(job.book_id).map((t) => t.index));
  fs.mkdirSync(audioDir(job.book_id), { recursive: true });
  for (const track of manifest.tracks) {
    if (track.status !== "done" || track.seconds === null || have.has(track.index)) continue;
    // The text first: a track is only listed once both of its files are here.
    for (const name of track.text ? [track.text, track.file] : [track.file]) {
      const partial = `${name}.part`;
      await scp(audioDir(job.book_id), `${host()}:${dir}/${name}`, partial);
      fs.renameSync(path.join(audioDir(job.book_id), partial), path.join(audioDir(job.book_id), name));
    }
    db()
      .prepare("INSERT OR REPLACE INTO audio_tracks (book_id, idx, title, seconds, chars, file) VALUES (?, ?, ?, ?, ?, ?)")
      .run(job.book_id, track.index, track.title, track.seconds, track.chars, track.file);
    have.add(track.index);
  }

  let state: JobState = "running";
  let error: string | null = null;
  if (manifest.state === "done" && manifest.tracks.every((t) => have.has(t.index))) {
    state = "done";
  } else if (runner !== "alive" && manifest.state !== "done") {
    // run_job.sh retries a crash five times before it gives up and exits.
    state = "failed";
    error = manifest.error ?? "The narration job stopped unexpectedly.";
  }
  setJob(job.book_id, { state, error, manifest: manifestText });
}

/** Put a failed job back to "running" if its runner turns out to be alive. */
async function recheck(job: JobRow): Promise<void> {
  const alive = await ssh(`kill -0 $(cat ${remoteDir(job.book_id)}/runner.pid 2>/dev/null) 2>/dev/null && echo alive || echo stopped`);
  if (alive.trim() !== "alive") return;
  // Keep updated_at as it is, so a job that keeps failing is not rechecked forever.
  db().prepare("UPDATE audio_jobs SET state = 'running', error = NULL WHERE book_id = ?").run(job.book_id);
  await refresh({ ...job, state: "running" });
}

let pumping = false;
let lastProblem: string | undefined;

/** One pass: update running jobs, then start the next queued one if the machine is free. */
export async function pump(): Promise<void> {
  if (pumping) return;
  if (narratedFromLaptop()) {
    lastProblem = undefined;
    return;
  }
  pumping = true;
  try {
    const jobs = db().prepare("SELECT * FROM audio_jobs WHERE state IN ('running', 'queued') ORDER BY created_at").all() as JobRow[];
    for (const job of jobs.filter((j) => j.state === "running")) await refresh(job);
    // A job marked failed in the last day is looked at again: the Mac may only have been
    // unreachable or restarting, and a job that is in fact still going should not stay "failed".
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const failed = db().prepare("SELECT * FROM audio_jobs WHERE state = 'failed' AND updated_at > ?").all(dayAgo) as JobRow[];
    for (const job of failed) await recheck(job);
    const stillRunning = db().prepare("SELECT COUNT(*) AS n FROM audio_jobs WHERE state = 'running'").get() as { n: number };
    const next = jobs.find((j) => j.state === "queued" && jobRow(j.book_id)?.state === "queued");
    if (next && stillRunning.n === 0) await start(next);
    lastProblem = undefined;
  } catch (error) {
    // Usually the narration machine being unreachable; the next pass tries again.
    lastProblem = error instanceof Error ? error.message.split("\n")[0] : String(error);
  } finally {
    pumping = false;
  }
}

/** Why the last pass failed, if it did. Shown in Admin. */
export function pumpProblem(): string | undefined {
  return lastProblem;
}

const holder = globalThis as unknown as { booklyAudioTimer?: NodeJS.Timeout };

/** Called once when the server starts. */
export function startAudioPump(): void {
  if (holder.booklyAudioTimer) return;
  holder.booklyAudioTimer = setInterval(() => void pump(), 30_000);
  setTimeout(() => void pump(), 3_000);
}

// --- what the screens need -----------------------------------------------------

const textName = (audioName: string) => audioName.replace(/\.[^.]+$/, ".json");

export function listTracks(bookId: string): Track[] {
  const rows = db()
    .prepare("SELECT idx AS 'index', title, seconds, chars, file FROM audio_tracks WHERE book_id = ? ORDER BY idx")
    .all(bookId) as Omit<Track, "hasText" | "version">[];
  if (rows.length === 0) return [];
  const dir = audioDir(bookId);
  const files = new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []);
  return rows.map((row) => ({
    ...row,
    hasText: files.has(textName(row.file)),
    version: files.has(row.file) ? Math.floor(fs.statSync(path.join(dir, row.file)).mtimeMs / 1000) : 0,
  }));
}

export function trackFile(bookId: string, index: number): string | undefined {
  const track = listTracks(bookId).find((t) => t.index === index);
  return track ? path.join(audioDir(bookId), track.file) : undefined;
}

/** The file with a track's text and timings, for the read-along display. */
export function trackTextFile(bookId: string, index: number): string | undefined {
  const track = listTracks(bookId).find((t) => t.index === index);
  return track?.hasText ? path.join(audioDir(bookId), textName(track.file)) : undefined;
}

export type AudioStatus = {
  state: JobState | "none";
  model?: TtsModel;
  error?: string;
  /** 0 to 100, by characters narrated. */
  percent: number;
  tracksReady: number;
  tracksTotal: number;
  /** A rough guess; undefined when there is nothing left or nothing to go on. */
  minutesLeft?: number;
  /** The EPUB is kept here, so the book can be narrated again in another voice. */
  hasEpub: boolean;
  /** Queued books are narrated when `pnpm narrate` runs on the owner's laptop. */
  fromLaptop: boolean;
};

export function audioStatus(bookId: string): AudioStatus {
  const job = jobRow(bookId);
  const tracksReady = listTracks(bookId).length;
  if (!job) return { state: "none", percent: 0, tracksReady, tracksTotal: tracksReady, hasEpub: hasEpub(bookId), fromLaptop: narratedFromLaptop() };
  const manifest = job.manifest ? (JSON.parse(job.manifest) as Manifest) : undefined;
  const total = manifest?.tracks.reduce((sum, t) => sum + t.chars, 0) ?? 0;
  const done = manifest?.tracks.reduce((sum, t) => sum + t.done_chars, 0) ?? 0;
  return {
    state: job.state,
    model: job.model,
    error: job.error ?? undefined,
    percent: job.state === "done" ? 100 : total ? Math.floor((done / total) * 100) : 0,
    tracksReady,
    tracksTotal: manifest?.tracks.length ?? tracksReady,
    minutesLeft:
      job.state === "running" && total > done ? Math.ceil((total - done) / (CHARS_PER_SECOND[job.model] ?? 10) / 60) : undefined,
    hasEpub: hasEpub(bookId),
    fromLaptop: narratedFromLaptop(),
  };
}

export type JobSummary = AudioStatus & { bookId: string; title: string };

export function listJobs(): JobSummary[] {
  const rows = db()
    .prepare("SELECT audio_jobs.book_id AS bookId, books.title FROM audio_jobs JOIN books ON books.id = audio_jobs.book_id ORDER BY audio_jobs.created_at DESC")
    .all() as { bookId: string; title: string }[];
  return rows.map((row) => ({ ...row, ...audioStatus(row.bookId) }));
}

// --- listening position ------------------------------------------------------------

export type Listening = { track: number; position: number; updatedAt: string };

/** Total characters in the book, including tracks not narrated yet. */
function bookChars(bookId: string, tracks: Track[]): number {
  const manifest = jobRow(bookId)?.manifest;
  const planned = manifest ? (JSON.parse(manifest) as Manifest).tracks.reduce((sum, t) => sum + t.chars, 0) : 0;
  return planned || tracks.reduce((sum, t) => sum + t.chars, 0);
}

/**
 * Where to start playing. Normally where listening stopped; but if reading
 * progress moved more recently (for example in Play Books), start from there.
 */
export function startPoint(bookId: string): Listening | undefined {
  const tracks = listTracks(bookId);
  if (tracks.length === 0) return undefined;
  const saved = db().prepare("SELECT track, position, updated_at AS updatedAt FROM listening WHERE book_id = ?").get(bookId) as
    | Listening
    | undefined;
  const shelf = getShelfEntry(bookId);
  const readMoved = shelf?.progressAt && shelf.progress > 0 && (!saved || Date.parse(shelf.progressAt) > Date.parse(saved.updatedAt) + 60_000);
  if (!readMoved || !shelf?.progressAt) return saved;

  let target = shelf.progress * bookChars(bookId, tracks);
  for (const track of tracks) {
    if (target <= track.chars) return { track: track.index, position: (target / track.chars) * track.seconds, updatedAt: shelf.progressAt };
    target -= track.chars;
  }
  return saved; // reading is ahead of what has been narrated so far
}

/** Remember the listening position and move the book's overall progress to match. */
export function saveListening(bookId: string, trackIndex: number, position: number): void {
  const tracks = listTracks(bookId);
  const track = tracks.find((t) => t.index === trackIndex);
  if (!track) return;
  const now = new Date().toISOString();
  db()
    .prepare(
      `INSERT INTO listening (book_id, track, position, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(book_id) DO UPDATE SET track = excluded.track, position = excluded.position, updated_at = excluded.updated_at`,
    )
    .run(bookId, trackIndex, Math.max(0, position), now);

  const before = tracks.filter((t) => t.index < trackIndex).reduce((sum, t) => sum + t.chars, 0);
  const within = Math.min(1, position / track.seconds) * track.chars;
  const shelf = getShelfEntry(bookId);
  if (!shelf || shelf.status === "library" || shelf.status === "want") setStatus(bookId, "reading");
  setProgress(bookId, (before + within) / bookChars(bookId, tracks), now);
}
