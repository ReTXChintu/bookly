/**
 * What the narration studio's server and browser code share: the shapes of its data, the voices
 * with their samples and speeds, and small formatting helpers. Nothing here touches the server.
 */

export type Tone = "ok" | "violet" | "gold" | "none" | "danger";
export type Badge = { text: string; tone: Tone };

export type StudioBook = {
  id: string;
  title: string;
  author: string;
  year?: string;
  coverUrl?: string;
  /** The colour of the glow behind the cover and of a cover drawn without a picture. */
  color: string;
  /** "Reading", "Want to read", "Finished", "Play Books", or undefined when not on a shelf. */
  shelf?: string;
};

export type SearchItem = StudioBook & { badges: Badge[]; manga: boolean; local: boolean };

export type JobState = "queued" | "running" | "paused" | "done" | "failed" | "cancelled" | "none";

export type MatchLevel = "strong" | "possible" | "unlikely";
export type Reason = { text: string; good: 1 | 0 | -1 };

export type Candidate = {
  id: string;
  title: string;
  creator?: string;
  language?: string;
  downloads: number;
  /** The download, pictures and all. */
  bytes: number;
  /** About what is kept: the text read from the pages. */
  textBytes?: number;
  fromScans: boolean;
  pageUrl: string;
  level: MatchLevel;
  score: number;
  reasons: Reason[];
  preview?: string;
  /** This copy is the text the book has now. */
  current: boolean;
};

export type TextSource = {
  kind: "upload" | "free" | "archive" | "unknown";
  label: string;
  short: string;
  itemId?: string;
  downloadedBytes?: number;
  keptBytes?: number;
  chapters?: number;
  chars?: number;
  setAt?: string;
};

export type JobBrief = { state: JobState; voice?: string; position?: number; percent: number; error?: string };

export type TextOptions = {
  book: StudioBook;
  job: JobBrief;
  narrated?: { voice?: string; tracks: number };
  /** The EPUB kept on the server for this book. */
  existing?: TextSource & { bytes: number };
  free?: { label: string; title: string; pageUrl: string; clean: boolean };
  /** Open Library's word on Internet Archive: "public", "borrowable", "printdisabled", "no_ebook". */
  access?: string;
  candidates: Candidate[];
  /** Internet Archive could not be searched just now. */
  archiveFailed: boolean;
  manga: boolean;
};

export type Place = "next" | "end";
export type SourceChoice = { kind: "existing" } | { kind: "free" } | { kind: "archive"; itemId: string };

export type StartFacts = {
  ok: true;
  title: string;
  downloadedBytes?: number;
  keptBytes: number;
  chapters?: number;
  chars?: number;
  /** "running" when it starts at once, else "queued". */
  state: JobState;
  /** Its place in the queue, from 1; 0 when it is narrating. */
  position: number;
  updated: boolean;
  source: string;
};

export type RailItem = {
  book: StudioBook;
  voice: string;
  state: JobState;
  percent: number;
  tracksReady: number;
  tracksTotal: number;
  /** The chapter being narrated now. */
  chapter?: string;
  minutesLeft?: number;
  /** How long narrating the rest takes, roughly. */
  estMinutes: number;
  /** Minutes until it starts; null when it waits on something else (paused, the laptop). */
  startsIn: number | null;
  source?: string;
  error?: string;
};

export type DoneItem = { book: StudioBook; voice: string; tracks: number; seconds: number; firstTrack?: number; updatedAt: string };

export type Narrator = {
  laptop: boolean;
  host: string;
  /** Laptop mode: `pnpm narrate --watch` checked in within three minutes. */
  live: boolean;
  seenAt?: string;
  problem?: string;
};

export type Rail = {
  narrator: Narrator;
  running: RailItem | null;
  queue: RailItem[];
  failed: RailItem[];
  done: DoneItem[];
};

export type LibraryItem = {
  book: StudioBook;
  audio: { state: JobState; label: string; tone: Tone; percent?: number; voice?: string; tracks: number };
  text: { label: string; kind: TextSource["kind"] } | null;
  hasEpub: boolean;
  freeKnown: boolean;
  manga?: { direction: "rtl" | "ltr"; pages: number; page: number; opened: boolean };
};

export type BookDetail = {
  item: LibraryItem;
  seconds: number;
  firstTrack?: number;
  firstTrackTitle?: string;
  source?: TextSource;
  free?: { label: string; pageUrl: string };
  access?: string;
  mangaFile?: { name: string | null; bytes: number; format: string };
};

// --- voices ------------------------------------------------------------------------------

/** The voices, with their samples (the same lines of Pride and Prejudice). Speeds as in lib/audio.ts. */
export const STUDIO_VOICES = [
  { id: "heart", name: "Heart", who: "American woman · warm and clear", cps: 130, seconds: 19, isDefault: true },
  { id: "emma", name: "Emma", who: "British woman · as fast as Heart", cps: 130, seconds: 19, isDefault: false },
  { id: "original", name: "Chatterbox", who: "More acted and dramatic", cps: 8, seconds: 15, isDefault: false },
  { id: "turbo", name: "Chatterbox Turbo", who: "Flatter, sometimes misreads", cps: 10, seconds: 17, isDefault: false },
] as const;
export type VoiceId = (typeof STUDIO_VOICES)[number]["id"];
/** A typical novel, for estimates when the text's length is not known yet. */
export const TYPICAL_CHARS = 280_000;

export function voiceName(id?: string): string {
  return STUDIO_VOICES.find((v) => v.id === id)?.name ?? "a voice";
}

export function voiceMinutes(id: string | undefined, chars: number): number {
  const cps = STUDIO_VOICES.find((v) => v.id === id)?.cps ?? 10;
  return chars / cps / 60;
}

// --- formatting ----------------------------------------------------------------------------

export function fmtBytes(bytes: number): string {
  if (bytes >= 1e7) return `${Math.round(bytes / 1e6)} MB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

export function fmtMin(minutes: number): string {
  let m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} min`;
  m = Math.round(m / 5) * 5;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function fmtSec(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function fmtDuration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function num(n: number): string {
  return n.toLocaleString("en-US");
}

export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.round((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}
