"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useToast } from "@/components/reader/Toaster";

export type PlayerTrack = { index: number; title: string; seconds: number; hasText: boolean; version: number };
export type PlayerBook = {
  bookId: string;
  title: string;
  author: string;
  coverUrl?: string;
  /** The narrator's first name ("Heart"), when it is one of the named voices. */
  voice?: string;
  tracks: PlayerTrack[];
};

export const SPEEDS = [0.8, 1, 1.1, 1.25, 1.5, 1.75, 2];
export const SLEEPS = [
  { id: "off", label: "Off" },
  { id: "15", label: "15 min" },
  { id: "30", label: "30 min" },
  { id: "45", label: "45 min" },
  { id: "60", label: "60 min" },
  { id: "chapter", label: "End of chapter" },
] as const;
export type SleepId = (typeof SLEEPS)[number]["id"];

const SAVE_EVERY_MS = 10_000;
/** The reader's settings in this browser, shared with the read-along page (text size and so on). */
export const PREFS_KEY = "bookly-reader";

function savedSpeed(): number {
  try {
    const speed = (JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as { speed?: number }).speed;
    return speed && speed >= 0.5 && speed <= 3 ? speed : 1;
  } catch {
    return 1;
  }
}

function keepSpeed(speed: number) {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Record<string, unknown>;
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, speed }));
  } catch {
    // Private browsing: the choice lasts for this visit.
  }
}

type Player = {
  book: PlayerBook | null;
  track: PlayerTrack | null;
  /** 1-based place of the track in the book's list. */
  number: number;
  position: number;
  playing: boolean;
  /** Something has played since the page opened: the mini player shows from then on. */
  started: boolean;
  speed: number;
  sleep: SleepId;
  audio: RefObject<HTMLAudioElement | null>;
  /** Make `book` the one being played. Keeps playing if it already is; `track` jumps to a chapter. */
  load: (book: PlayerBook, start?: { track: number; position: number }, options?: { track?: number; play?: boolean }) => void;
  toggle: () => void;
  seek: (seconds: number, play?: boolean) => void;
  skip: (seconds: number) => void;
  goTo: (index: number, seconds?: number, play?: boolean) => void;
  step: (direction: 1 | -1) => void;
  setSpeed: (speed: number) => void;
  setSleep: (sleep: SleepId) => void;
  close: () => void;
};

const PlayerContext = createContext<Player | null>(null);

export function usePlayer(): Player {
  const player = useContext(PlayerContext);
  if (!player) throw new Error("usePlayer needs the PlayerProvider");
  return player;
}

/**
 * The one audiobook player of the app. Its <audio> lives in the app's layout, so narration goes on
 * while you look at other pages (the mini player at the bottom controls it), and the read-along
 * page is a view onto the same playback. Saves where you are every few seconds, on pause and when
 * the tab is hidden or closed.
 */
export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const toast = useToast();
  const audio = useRef<HTMLAudioElement | null>(null);
  const [book, setBook] = useState<PlayerBook | null>(null);
  const [current, setCurrent] = useState(0);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [speed, setSpeedState] = useState(1);
  const [sleep, setSleepState] = useState<SleepId>("off");
  const sleepAt = useRef<number | null>(null);
  const pendingSeek = useRef<number | null>(null);
  const autoplay = useRef(false);
  // The latest values, for callbacks that outlive a render (timers, media keys, page hide).
  const live = useRef({ book, current });
  useEffect(() => {
    live.current = { book, current };
  }, [book, current]);

  useEffect(() => {
    const kept = savedSpeed();
    if (kept !== 1) setTimeout(() => setSpeedState(kept), 0);
  }, []);

  const track = book?.tracks.find((t) => t.index === current) ?? book?.tracks[0] ?? null;
  const number = book && track ? book.tracks.indexOf(track) + 1 : 0;

  const save = useCallback(() => {
    const el = audio.current;
    const { book: now, current: index } = live.current;
    if (!el || !now || !Number.isFinite(el.currentTime)) return;
    // keepalive lets the request finish even while the page is closing.
    void fetch(`/api/v1/books/${encodeURIComponent(now.bookId)}/listening`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ track: index, position: el.currentTime }),
      keepalive: true,
    }).catch(() => undefined);
  }, []);

  const goTo = useCallback((index: number, seconds = 0, play = true) => {
    pendingSeek.current = seconds;
    autoplay.current = play;
    setPosition(seconds);
    setCurrent(index);
    const el = audio.current;
    // The same track again (a chapter row pressed twice): no new source will load, so act now.
    if (el && live.current.current === index && el.readyState > 0) {
      el.currentTime = seconds;
      pendingSeek.current = null;
      if (play) void el.play().catch(() => undefined);
      autoplay.current = false;
    }
  }, []);

  const load = useCallback<Player["load"]>(
    (next, start, options = {}) => {
      const now = live.current.book;
      if (now && now.bookId === next.bookId) {
        // The same book: keep playing; take in chapters narrated since.
        if (now.tracks.length !== next.tracks.length) setBook(next);
        if (options.track !== undefined && next.tracks.some((t) => t.index === options.track)) goTo(options.track, 0, options.play ?? true);
        return;
      }
      if (now) save();
      const first = options.track ?? (next.tracks.some((t) => t.index === start?.track) ? start!.track : next.tracks[0]?.index ?? 0);
      const seconds = options.track === undefined && start?.track === first ? start.position : 0;
      pendingSeek.current = seconds;
      autoplay.current = options.play ?? false;
      setBook(next);
      setCurrent(first);
      setPosition(seconds);
      setPlaying(false);
    },
    [goTo, save],
  );

  const toggle = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => toast("Press play to start the narration"));
    else el.pause();
  }, [toast]);

  const seek = useCallback((seconds: number, play = false) => {
    const el = audio.current;
    if (!el) return;
    const end = Number.isFinite(el.duration) && el.duration ? el.duration - 0.05 : Infinity;
    el.currentTime = Math.min(Math.max(0, seconds), end);
    setPosition(el.currentTime);
    if (play && el.paused) void el.play().catch(() => undefined);
  }, []);

  const skip = useCallback((seconds: number) => {
    const el = audio.current;
    if (el) seek(el.currentTime + seconds);
  }, [seek]);

  const step = useCallback(
    (direction: 1 | -1) => {
      const { book: now, current: index } = live.current;
      if (!now) return;
      const at = now.tracks.findIndex((t) => t.index === index);
      const next = now.tracks[at + direction];
      if (next) goTo(next.index, 0, !audio.current?.paused || direction === 1);
    },
    [goTo],
  );

  const setSpeed = useCallback((value: number) => {
    setSpeedState(value);
    keepSpeed(value);
    if (audio.current) {
      audio.current.defaultPlaybackRate = value;
      audio.current.playbackRate = value;
    }
  }, []);

  const setSleep = useCallback(
    (value: SleepId) => {
      setSleepState(value);
      sleepAt.current = /^\d+$/.test(value) ? Date.now() + Number(value) * 60_000 : null;
      if (value === "chapter") toast("Sleep timer: stops at the end of this chapter");
      else if (value !== "off") toast(`Sleep timer: stops in ${value} min`);
    },
    [toast],
  );

  const close = useCallback(() => {
    audio.current?.pause();
    save();
    setBook(null);
    setStarted(false);
    setPlaying(false);
  }, [save]);

  // Save regularly while playing, and when the tab is hidden or closed.
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(save, SAVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [playing, save]);
  // Leaving the reading app (for Admin) stops the narration: remember where it was.
  useEffect(() => save, [save]);
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
    };
  }, [save]);

  // The sleep timer.
  useEffect(() => {
    if (!/^\d+$/.test(sleep)) return;
    const timer = setInterval(() => {
      if (sleepAt.current !== null && Date.now() >= sleepAt.current) {
        audio.current?.pause();
        sleepAt.current = null;
        setSleepState("off");
        toast("Sleep timer: narration paused");
      }
    }, 5_000);
    return () => clearInterval(timer);
  }, [sleep, toast]);

  // Lock-screen and headphone controls.
  useEffect(() => {
    if (!book || !track || !("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: book.author,
      album: book.title,
      artwork: book.coverUrl ? [{ src: book.coverUrl }] : [],
    });
    navigator.mediaSession.setActionHandler("play", toggle);
    navigator.mediaSession.setActionHandler("pause", toggle);
    navigator.mediaSession.setActionHandler("seekbackward", () => skip(-15));
    navigator.mediaSession.setActionHandler("seekforward", () => skip(30));
    navigator.mediaSession.setActionHandler("previoustrack", () => step(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => step(1));
  }, [book, track, toggle, skip, step]);

  const value = useMemo<Player>(
    () => ({ book, track, number, position, playing, started, speed, sleep, audio, load, toggle, seek, skip, goTo, step, setSpeed, setSleep, close }),
    [book, track, number, position, playing, started, speed, sleep, load, toggle, seek, skip, goTo, step, setSpeed, setSleep, close],
  );

  return (
    <PlayerContext.Provider value={value}>
      {children}
      {book && track ? (
        <audio
          ref={audio}
          src={`/api/audio/${encodeURIComponent(book.bookId)}/${track.index}?v=${track.version}`}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (pendingSeek.current !== null) el.currentTime = pendingSeek.current;
            pendingSeek.current = null;
            el.defaultPlaybackRate = speed;
            el.playbackRate = speed;
            if (autoplay.current) void el.play().catch(() => toast("Press play to start the narration"));
            autoplay.current = false;
          }}
          onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
          onSeeked={(e) => setPosition(e.currentTarget.currentTime)}
          onPlay={(e) => {
            e.currentTarget.playbackRate = speed;
            setPlaying(true);
            setStarted(true);
          }}
          onPause={() => {
            setPlaying(false);
            save();
          }}
          onEnded={() => {
            setPlaying(false);
            if (sleep === "chapter") {
              setSleepState("off");
              toast("Sleep timer: stopped at the end of the chapter");
              return;
            }
            const at = book.tracks.findIndex((t) => t.index === track.index);
            const next = book.tracks[at + 1];
            if (next) {
              toast(`Up next: ${next.title}`);
              goTo(next.index, 0, true);
            } else {
              toast("That is the end of the audiobook");
            }
          }}
        />
      ) : null}
    </PlayerContext.Provider>
  );
}
