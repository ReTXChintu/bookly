"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

export type PlayerTrack = { index: number; title: string; seconds: number; hasText: boolean; version: number };

type Props = {
  bookId: string;
  title: string;
  author: string;
  coverUrl?: string;
  /** The narrator's name, for "Heart is reading". */
  voice?: string;
  tracks: PlayerTrack[];
  start?: { track: number; position: number };
  /** Shown while more tracks are still being narrated. */
  notice?: string;
};

/** One paragraph of a track as services/tts/job.py writes it; sentences are [char start, char end, seconds start, seconds end]. */
type Paragraph = { text: string; heading?: boolean; sentences: [number, number, number, number][] };
type TrackText = { paragraphs: Paragraph[] };
type Sentence = { paragraph: number; from: number; to: number; start: number; end: number };

// The reading page's own colours, from the design: text already read is dimmed, the
// sentence being spoken is the strongest ink on a soft band, the rest is normal ink.
const THEMES = {
  light: { bg: "#f7f4ee", panel: "#efebe3", panel2: "#e4ded1", line: "#d6cfc0", ink: "#1f1b16", strong: "#120d08", read: "#6f675b", muted: "#665e52", band: "#f6d6bd", accent: "#9a4a1c", onAccent: "#fff8f1" },
  sepia: { bg: "#f1e6d0", panel: "#eadcc0", panel2: "#dfcfae", line: "#cfbc95", ink: "#3b2d1e", strong: "#22160a", read: "#735f45", muted: "#66533b", band: "#e2c48c", accent: "#8a4318", onAccent: "#fff6ea" },
  dark: { bg: "#14120f", panel: "#1d1a16", panel2: "#29251f", line: "#38332b", ink: "#ddd6ca", strong: "#fff8ee", read: "#948b7d", muted: "#a39a8b", band: "rgba(224,147,95,0.26)", accent: "#e0935f", onAccent: "#1a120b" },
} as const;
type ThemeId = keyof typeof THEMES;

const SIZES = [16, 18, 20, 22, 24];
const SPACINGS = [1.5, 1.7, 1.9];
const SPEEDS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const SLEEP_CHOICES = [
  { id: "off", label: "Sleep timer off" },
  { id: "15", label: "Stop in 15 min" },
  { id: "30", label: "Stop in 30 min" },
  { id: "45", label: "Stop in 45 min" },
  { id: "60", label: "Stop in 60 min" },
  { id: "chapter", label: "Stop at the end of this chapter" },
];
/** The short form shown under the moon on a narrow screen. */
const SLEEP_SHORT: Record<string, string> = { off: "Sleep", "15": "15 min", "30": "30 min", "45": "45 min", "60": "60 min", chapter: "Ch. end" };
const SAVE_EVERY_MS = 10_000;
const PREFS_KEY = "bookly-reader";

type Prefs = { theme: ThemeId; size: number; spacing: number; speed: number; view: "text" | "cover" };

function loadPrefs(): Prefs {
  const system: ThemeId = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  const defaults: Prefs = { theme: system, size: 20, spacing: 1.7, speed: 1, view: "text" };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return {
      theme: saved.theme && saved.theme in THEMES ? saved.theme : defaults.theme,
      size: SIZES.includes(saved.size ?? 0) ? saved.size! : defaults.size,
      spacing: SPACINGS.includes(saved.spacing ?? 0) ? saved.spacing! : defaults.spacing,
      speed: SPEEDS.includes(saved.speed ?? 0) ? saved.speed! : defaults.speed,
      view: saved.view === "cover" ? "cover" : "text",
    };
  } catch {
    return defaults;
  }
}

function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** A length of listening in words: 11 h 35 min, 48 min. */
function span(totalSeconds: number): string {
  const minutes = Math.max(0, Math.round(totalSeconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** The sentence being spoken at `time`: the last one that has started. -1 before the first. */
function sentenceAt(sentences: Sentence[], time: number): number {
  let low = 0;
  let high = sentences.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (sentences[middle].start <= time + 0.05) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function Icon({ path, size = 22 }: { path: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {path}
    </svg>
  );
}

const ICONS = {
  play: <path d="M8.5 5.2v13.6L19 12z" fill="currentColor" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" strokeWidth="3" />,
  chevron: <path d="M15 5l-7 7 7 7" />,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  back: (
    <>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5" />
      <path d="M4 3.5v4h4" />
      <text x="12" y="15" textAnchor="middle" fontSize="7" fontWeight="700" fill="currentColor" stroke="none" fontFamily="var(--font-figtree), sans-serif">15</text>
    </>
  ),
  forward: (
    <>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5" />
      <path d="M20 3.5v4h-4" />
      <text x="12" y="15" textAnchor="middle" fontSize="7" fontWeight="700" fill="currentColor" stroke="none" fontFamily="var(--font-figtree), sans-serif">30</text>
    </>
  ),
  previous: <path d="M6 5v14M19 5.5v13L8.5 12z" />,
  next: <path d="M18 5v14M5 5.5v13L15.5 12z" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
};

export default function Player({ bookId, title, author, coverUrl, voice, tracks, start, notice }: Props) {
  const audio = useRef<HTMLAudioElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const firstIndex = tracks.some((t) => t.index === start?.track) ? start!.track : tracks[0].index;
  const [current, setCurrent] = useState(firstIndex);
  const [position, setPosition] = useState(start?.track === firstIndex ? start.position : 0);
  const [playing, setPlaying] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [loaded, setLoaded] = useState<{ key: string; text: TrackText | null } | null>(null);
  const [active, setActive] = useState(-1);
  // Following: the page scrolls by itself to keep the spoken sentence in view.
  const [following, setFollowing] = useState(true);
  const [voiceIs, setVoiceIs] = useState<"above" | "below" | "here">("here");
  const [sheet, setSheet] = useState<"chapters" | "text" | null>(null);
  const [sleep, setSleep] = useState("off");
  const sleepAt = useRef<number | null>(null);
  // Where to seek once the next track's audio has loaded.
  const pendingSeek = useRef<number | null>(start?.track === firstIndex ? start.position : null);
  const autoplay = useRef(false);

  const track = tracks.find((t) => t.index === current) ?? tracks[0];
  const theme = THEMES[prefs.theme];
  const textKey = `${track.index}:${track.version}`;
  const text = loaded?.key === textKey ? loaded.text : null;
  const loadingText = track.hasText && loaded?.key !== textKey;
  const showText = prefs.view === "text" && track.hasText;

  const update = useCallback((change: Partial<Prefs>) => {
    setPrefs((before) => {
      const next = { ...before, ...change };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        // Private browsing: the choice lasts for this visit only.
      }
      return next;
    });
  }, []);

  // --- the track's text -------------------------------------------------------

  useEffect(() => {
    if (!track.hasText) return;
    let cancelled = false;
    fetch(`/api/audio/${bookId}/${track.index}/text?v=${track.version}`)
      .then((response) => (response.ok ? (response.json() as Promise<TrackText>) : null))
      .catch(() => null)
      .then((data) => {
        if (!cancelled) setLoaded({ key: textKey, text: data });
      });
    return () => {
      cancelled = true;
    };
  }, [bookId, track.index, track.version, track.hasText, textKey]);

  const sentences = useMemo<Sentence[]>(
    () =>
      (text?.paragraphs ?? []).flatMap((paragraph, number) =>
        paragraph.sentences.map(([from, to, startsAt, endsAt]) => ({ paragraph: number, from, to, start: startsAt, end: endsAt })),
      ),
    [text],
  );

  // Keep the highlight on the sentence being spoken. While playing this runs every frame,
  // because the audio element only reports its time about four times a second.
  useEffect(() => {
    const el = audio.current;
    if (!el || sentences.length === 0) return;
    let frame = 0;
    const tick = () => {
      setActive(sentenceAt(sentences, el.currentTime));
      if (!el.paused) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [sentences, playing, position]);

  const scrollToVoice = useCallback((glide: boolean) => {
    const box = pane.current;
    const spoken = box?.querySelector<HTMLElement>("[aria-current='true']") ?? box?.querySelector<HTMLElement>("[data-s='0']");
    if (!box || !spoken) return;
    // The spoken line sits about 30% down the page: what was just read is above it, what comes next below.
    const top = spoken.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight * 0.3;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: Math.max(0, top), behavior: glide && !still ? "smooth" : "auto" });
  }, []);

  useEffect(() => {
    if (following && showText) scrollToVoice(true);
  }, [active, following, showText, sentences, prefs.size, prefs.spacing, scrollToVoice]);

  // Scrolling by hand stops the page following; the voice and the highlight carry on.
  useEffect(() => {
    const box = pane.current;
    if (!box) return;
    const letGo = () => setFollowing(false);
    const onKey = (event: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key)) letGo();
    };
    const onPointer = (event: PointerEvent) => {
      if (event.target === box && event.offsetX > box.clientWidth) letGo(); // a drag on the scrollbar
    };
    const onScroll = () => {
      const spoken = box.querySelector<HTMLElement>("[aria-current='true']");
      if (!spoken) return;
      const frame = box.getBoundingClientRect();
      const at = spoken.getBoundingClientRect();
      setVoiceIs(at.bottom < frame.top ? "above" : at.top > frame.bottom ? "below" : "here");
    };
    box.addEventListener("wheel", letGo, { passive: true });
    box.addEventListener("touchmove", letGo, { passive: true });
    box.addEventListener("keydown", onKey);
    box.addEventListener("pointerdown", onPointer);
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      box.removeEventListener("wheel", letGo);
      box.removeEventListener("touchmove", letGo);
      box.removeEventListener("keydown", onKey);
      box.removeEventListener("pointerdown", onPointer);
      box.removeEventListener("scroll", onScroll);
    };
  }, [showText]);

  // --- playback -----------------------------------------------------------------

  const save = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    // keepalive lets the request finish even while the page is closing.
    void fetch(`/api/v1/books/${bookId}/listening`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ track: current, position: el.currentTime }),
      keepalive: true,
    }).catch(() => undefined);
  }, [bookId, current]);

  const goTo = useCallback((index: number, seconds = 0, play = true) => {
    pendingSeek.current = seconds;
    autoplay.current = play;
    setPosition(seconds);
    setActive(-1);
    setFollowing(true);
    setCurrent(index);
    setSheet(null);
    pane.current?.scrollTo({ top: 0 });
  }, []);

  const step = useCallback(
    (direction: 1 | -1) => {
      const at = tracks.findIndex((t) => t.index === current);
      const next = tracks[at + direction];
      if (next) goTo(next.index, 0, playing || direction === 1);
    },
    [tracks, current, playing, goTo],
  );

  const seek = useCallback((seconds: number) => {
    const el = audio.current;
    if (!el) return;
    el.currentTime = Math.min(Math.max(0, seconds), el.duration || Infinity);
    setPosition(el.currentTime);
    setFollowing(true);
  }, []);

  /** Back 15 s and forward 30 s land on the start of the sentence at the new time. */
  const skip = useCallback(
    (seconds: number) => {
      const el = audio.current;
      if (!el) return;
      const target = el.currentTime + seconds;
      const at = sentenceAt(sentences, target);
      seek(at >= 0 && target < (el.duration || Infinity) ? sentences[at].start : target);
    },
    [sentences, seek],
  );

  const toggle = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  }, []);

  // Save regularly while playing, and when the tab is hidden or closed.
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(save, SAVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [playing, save]);
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
    };
  }, [save]);

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = prefs.speed;
  }, [prefs.speed, current]);

  // Sleep timer.
  useEffect(() => {
    sleepAt.current = /^\d+$/.test(sleep) ? Date.now() + Number(sleep) * 60_000 : null;
    if (sleepAt.current === null) return;
    const timer = setInterval(() => {
      if (sleepAt.current !== null && Date.now() >= sleepAt.current) {
        audio.current?.pause();
        setSleep("off");
      }
    }, 5_000);
    return () => clearInterval(timer);
  }, [sleep]);

  // Space, arrows and F, as listed beside the page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || (target && /^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(target.tagName))) return;
      if (event.key === " ") {
        event.preventDefault();
        toggle();
      } else if (event.key === "ArrowLeft") skip(-15);
      else if (event.key === "ArrowRight") skip(30);
      else if (event.key.toLowerCase() === "f") {
        setFollowing(true);
        scrollToVoice(true);
      } else if (event.key === "Escape") setSheet(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, skip, scrollToVoice]);

  // Lock-screen and headphone controls.
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: author,
      album: title,
      artwork: coverUrl ? [{ src: coverUrl }] : [],
    });
    navigator.mediaSession.setActionHandler("play", toggle);
    navigator.mediaSession.setActionHandler("pause", toggle);
    navigator.mediaSession.setActionHandler("seekbackward", () => skip(-15));
    navigator.mediaSession.setActionHandler("seekforward", () => skip(30));
    navigator.mediaSession.setActionHandler("previoustrack", () => step(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => step(1));
  }, [track.title, author, title, coverUrl, toggle, skip, step]);

  // --- pieces of the screen --------------------------------------------------------

  const vars = {
    "--r-bg": theme.bg,
    "--r-panel": theme.panel,
    "--r-panel-2": theme.panel2,
    "--r-line": theme.line,
    "--r-ink": theme.ink,
    "--r-strong": theme.strong,
    "--r-read": theme.read,
    "--r-muted": theme.muted,
    "--r-band": theme.band,
    "--r-accent": theme.accent,
    "--r-on-accent": theme.onAccent,
    colorScheme: prefs.theme === "dark" ? "dark" : "light",
  } as CSSProperties;

  const number = tracks.findIndex((t) => t.index === track.index) + 1;
  const totalSeconds = tracks.reduce((sum, t) => sum + t.seconds, 0);
  const heard = tracks.slice(0, number - 1).reduce((sum, t) => sum + t.seconds, 0) + Math.min(position, track.seconds);
  const chapterPercent = Math.min(100, (position / track.seconds) * 100);
  const narrator = playing ? (voice ? `${voice} is reading` : "Reading") : "Paused";
  const byline = [author, voice ? `read by ${voice}` : ""].filter(Boolean).join(" · ");
  const sizeAt = SIZES.indexOf(prefs.size);

  const iconButton = "grid shrink-0 cursor-pointer place-items-center rounded-full text-[var(--r-ink)] transition hover:bg-[var(--r-panel-2)]";
  const label = "text-[13px] font-semibold text-[var(--r-muted)]";
  const segment = (on: boolean) =>
    `h-11 cursor-pointer rounded-xl text-sm font-semibold transition ${on ? "bg-[var(--r-accent)] text-[var(--r-on-accent)]" : "text-[var(--r-ink)]"}`;

  const chapterList = (
    <ol className="flex flex-col gap-0.5">
      {tracks.map((t, i) => {
        const on = t.index === track.index;
        return (
          <li key={t.index}>
            <button
              type="button"
              onClick={() => goTo(t.index)}
              aria-current={on ? "true" : undefined}
              className={`flex min-h-[52px] w-full cursor-pointer items-center gap-3.5 rounded-xl px-3 py-1.5 text-left text-[var(--r-ink)] transition hover:bg-[var(--r-panel-2)] ${on ? "bg-[var(--r-panel-2)]" : ""}`}
            >
              <span className={`w-6 shrink-0 text-sm font-semibold tabular-nums ${on ? "text-[var(--r-accent)]" : "text-[var(--r-muted)]"}`}>{i + 1}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-px">
                <span className="font-reading truncate text-[17px]">{t.title}</span>
                {on ? (
                  <span className="text-xs font-semibold text-[var(--r-accent)] tabular-nums">
                    Reading now · {clock(position)} of {clock(t.seconds)}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-[13px] text-[var(--r-muted)] tabular-nums">{clock(t.seconds)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );

  const textSettings = (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-col gap-2">
        <p className={label}>Page</p>
        <div className="grid grid-cols-3 gap-2.5">
          {(Object.keys(THEMES) as ThemeId[]).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={prefs.theme === id}
              onClick={() => update({ theme: id })}
              className="flex h-[76px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[14px] border"
              style={{
                background: THEMES[id].bg,
                color: THEMES[id].ink,
                borderColor: prefs.theme === id ? theme.accent : theme.line,
                boxShadow: prefs.theme === id ? `inset 0 0 0 1px ${theme.accent}` : undefined,
              }}
            >
              <span className="font-reading text-[22px] leading-tight" aria-hidden="true">Aa</span>
              <span className="text-[13px] font-semibold">{id[0].toUpperCase() + id.slice(1)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <p className={`${label} flex justify-between`}>
          <span>Text size</span>
          <span className="tabular-nums">{prefs.size} px</span>
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Smaller text"
            disabled={sizeAt <= 0}
            onClick={() => update({ size: SIZES[sizeAt - 1] })}
            className="font-reading h-12 w-[52px] shrink-0 cursor-pointer rounded-xl bg-[var(--r-panel-2)] text-[15px] disabled:cursor-default disabled:opacity-50"
          >
            A
          </button>
          <div className="grid flex-1 grid-cols-5 gap-1.5">
            {SIZES.map((size, i) => (
              <button
                key={size}
                type="button"
                aria-pressed={prefs.size === size}
                aria-label={`Text size ${size}`}
                onClick={() => update({ size })}
                className="flex h-11 cursor-pointer items-center"
              >
                <span className="h-1.5 w-full rounded-full" style={{ background: i <= sizeAt ? theme.accent : theme.line }} />
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Larger text"
            disabled={sizeAt >= SIZES.length - 1}
            onClick={() => update({ size: SIZES[sizeAt + 1] })}
            className="font-reading h-12 w-[52px] shrink-0 cursor-pointer rounded-xl bg-[var(--r-panel-2)] text-2xl disabled:cursor-default disabled:opacity-50"
          >
            A
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <p className={label}>Line spacing</p>
        <div className="grid grid-cols-3 gap-0.5 rounded-[14px] bg-[var(--r-panel-2)] p-0.5">
          {SPACINGS.map((spacing, i) => (
            <button key={spacing} type="button" className={segment(prefs.spacing === spacing)} aria-pressed={prefs.spacing === spacing} onClick={() => update({ spacing })}>
              {["Compact", "Normal", "Open"][i]}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <p className={label}>Show</p>
        <div className="grid grid-cols-2 gap-0.5 rounded-[14px] bg-[var(--r-panel-2)] p-0.5">
          <button type="button" className={segment(prefs.view === "text")} aria-pressed={prefs.view === "text"} onClick={() => update({ view: "text" })}>Text</button>
          <button type="button" className={segment(prefs.view === "cover")} aria-pressed={prefs.view === "cover"} onClick={() => update({ view: "cover" })}>Cover</button>
        </div>
      </div>
    </div>
  );

  const spokenNow = active >= 0 && text ? text.paragraphs[sentences[active].paragraph].text.slice(sentences[active].from, sentences[active].to) : "";

  const reading = (
    <p className="flex items-center gap-2 text-sm whitespace-nowrap text-[var(--r-muted)]">
      <span className={`eq ${playing ? "eq-on" : ""}`} aria-hidden="true"><i /><i /><i /></span>
      {narrator}
    </p>
  );

  /** One paragraph of the page, cut into its sentences so each can be lit and tapped. */
  const pieces = (paragraph: Paragraph, at: number): ReactNode[] => {
    const parts: ReactNode[] = [];
    let cursor = 0;
    sentences.forEach((sentence, i) => {
      if (sentence.paragraph !== at) return;
      if (sentence.from > cursor) parts.push(paragraph.text.slice(cursor, sentence.from));
      const state = i === active ? "spoken" : i < active ? "read" : "ahead";
      parts.push(
        <span
          key={i}
          data-s={i}
          aria-current={state === "spoken" ? "true" : undefined}
          onClick={() => seek(sentence.start)}
          className="cursor-pointer rounded-[4px] py-0.5 transition-colors duration-[350ms] [-webkit-box-decoration-break:clone] [box-decoration-break:clone]"
          style={{
            color: state === "spoken" ? "var(--r-strong)" : state === "read" ? "var(--r-read)" : "var(--r-ink)",
            backgroundColor: state === "spoken" ? "var(--r-band)" : "transparent",
          }}
        >
          {paragraph.text.slice(sentence.from, sentence.to)}
        </span>,
      );
      cursor = sentence.to;
    });
    if (cursor < paragraph.text.length) parts.push(paragraph.text.slice(cursor));
    return parts;
  };

  // Headings the chapter opens with are set as its title; the rest of the text follows below the rule.
  const paragraphs = text?.paragraphs ?? [];
  const opening = paragraphs.findIndex((paragraph) => !paragraph.heading);
  const titles = opening === -1 ? paragraphs.length : opening;

  const cover = (width: number, height: number, shadow: string) =>
    coverUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={coverUrl} alt="" className="shrink-0 rounded object-cover" style={{ width, height, boxShadow: shadow }} />
    ) : (
      <div
        aria-hidden="true"
        className="font-reading flex shrink-0 items-center justify-center overflow-hidden rounded bg-[#3d5246] p-2 text-center leading-[1.12] font-medium text-[#f1e6d0]"
        style={{ width, height, boxShadow: shadow, fontSize: Math.max(12, width / 7) }}
      >
        {title}
      </div>
    );

  const speedControl = (
    <select
      value={prefs.speed}
      onChange={(e) => update({ speed: Number(e.target.value) })}
      aria-label="Reading speed"
      className="cursor-pointer bg-[var(--r-panel)] font-bold text-[var(--r-ink)] tabular-nums outline-none"
    >
      {SPEEDS.map((s) => (
        <option key={s} value={s}>{s}×</option>
      ))}
    </select>
  );
  const sleepControl = (
    <select
      value={sleep}
      onChange={(e) => setSleep(e.target.value)}
      aria-label="Sleep timer"
      className="max-w-full min-w-0 cursor-pointer truncate bg-[var(--r-panel)] text-[var(--r-ink)] outline-none"
    >
      {SLEEP_CHOICES.map((choice) => (
        <option key={choice.id} value={choice.id}>{choice.label}</option>
      ))}
    </select>
  );

  const slider = (
    <input
      type="range"
      min={0}
      max={track.seconds}
      step={1}
      value={Math.min(position, track.seconds)}
      onChange={(e) => seek(Number(e.target.value))}
      aria-label="Position in this chapter"
      className="seek min-w-0 flex-1"
      style={{ "--seek": `${chapterPercent}%` } as CSSProperties}
    />
  );

  const transport = (large: boolean) => (
    <>
      <button type="button" className={`${iconButton} h-10 w-10`} onClick={() => step(-1)} aria-label="Previous chapter"><Icon path={ICONS.previous} size={20} /></button>
      <button type="button" className={`${iconButton} h-12 w-12`} onClick={() => skip(-15)} aria-label="Back 15 seconds"><Icon path={ICONS.back} size={large ? 32 : 30} /></button>
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause" : "Play"}
        className={`grid shrink-0 cursor-pointer place-items-center rounded-full bg-[var(--r-accent)] text-[var(--r-on-accent)] transition hover:opacity-90 ${large ? "h-14 w-14" : "h-16 w-16"}`}
      >
        <Icon path={playing ? ICONS.pause : ICONS.play} size={large ? 24 : 28} />
      </button>
      <button type="button" className={`${iconButton} h-12 w-12`} onClick={() => skip(30)} aria-label="Forward 30 seconds"><Icon path={ICONS.forward} size={large ? 32 : 30} /></button>
      <button type="button" className={`${iconButton} h-10 w-10`} onClick={() => step(1)} aria-label="Next chapter"><Icon path={ICONS.next} size={20} /></button>
    </>
  );

  return (
    <div style={vars} className="fixed inset-0 z-20 flex flex-col bg-[var(--r-bg)] text-[var(--r-ink)] transition-colors duration-300">
      {/* Top bar */}
      <header className="flex items-center gap-3 border-b border-[var(--r-line)] bg-[var(--r-panel)] px-4 py-2 lg:px-8">
        <Link href={`/book/${bookId}`} className="flex min-h-11 min-w-0 items-center gap-2" aria-label={`Back to ${title}`}>
          <Icon path={ICONS.chevron} />
          <span className="font-reading truncate text-[19px] font-medium text-[var(--r-strong)]">{title}</span>
        </Link>
        {byline ? <span className="hidden shrink-0 text-sm text-[var(--r-muted)] lg:block">{byline}</span> : null}
        <span className="flex-1" />
        <div className="hidden lg:block">{reading}</div>
        <button type="button" className={`${iconButton} font-reading h-11 w-11 text-xl font-medium lg:hidden`} aria-label="Text settings" onClick={() => setSheet("text")}>Aa</button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Chapters */}
        <aside className="hidden w-[300px] shrink-0 flex-col gap-3.5 border-r border-[var(--r-line)] bg-[var(--r-panel)] px-3 pt-6 pb-4 lg:flex" aria-label="Chapters">
          <div className="flex flex-col gap-0.5 px-3">
            <h2 className="font-reading text-[22px] font-medium text-[var(--r-strong)]">Chapters</h2>
            <p className="text-[13px] text-[var(--r-muted)]">{tracks.length} {tracks.length === 1 ? "chapter" : "chapters"} · {span(totalSeconds)}</p>
          </div>
          <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
            {chapterList}
            {notice ? <p className="px-3 py-3 text-xs text-[var(--r-muted)]">{notice}</p> : null}
          </div>
          <div className="flex flex-col gap-2 border-t border-[var(--r-line)] px-3 pt-3">
            <div className="flex justify-between text-[13px] text-[var(--r-muted)]">
              <span>Whole book</span>
              <span className="tabular-nums">{Math.round((heard / totalSeconds) * 100)}% · {span(totalSeconds - heard)} left</span>
            </div>
            <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-[var(--r-panel-2)]">
              <div className="h-full bg-[var(--r-accent)]" style={{ width: `${(heard / totalSeconds) * 100}%` }} />
            </div>
          </div>
        </aside>

        {/* The page */}
        <div className="relative flex min-w-0 flex-1 flex-col">
          {showText ? (
            <div
              ref={pane}
              tabIndex={0}
              className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-[120px] outline-none [mask-image:linear-gradient(to_bottom,transparent_0,#000_40px,#000_calc(100%-80px),transparent_100%)] lg:px-12 lg:pt-14 lg:pb-[200px]"
              aria-label="Book text"
            >
              <div className="font-reading mx-auto max-w-[680px] text-pretty" style={{ fontSize: prefs.size, lineHeight: prefs.spacing }}>
                <div className="flex flex-col items-center gap-2.5 text-center">
                  <p className="font-sans text-xs leading-normal font-semibold tracking-[0.16em] text-[var(--r-muted)] uppercase">{title}</p>
                  {titles === 0 ? <h1 className="text-[28px] leading-[1.2] font-medium text-[var(--r-strong)]">{track.title}</h1> : null}
                  {paragraphs.slice(0, titles).map((paragraph, at) => (
                    <h2 key={at} className="text-[28px] leading-[1.2] font-medium">{pieces(paragraph, at)}</h2>
                  ))}
                  <div aria-hidden="true" className="h-px w-10 bg-[var(--r-line)]" />
                </div>
                <div className="mt-[26px]">
                  {loadingText ? <p className="text-[var(--r-muted)]">Opening the page…</p> : null}
                  {!loadingText && !text ? <p className="text-[var(--r-muted)]">The text of this chapter could not be loaded. The audio still plays.</p> : null}
                  {paragraphs.map((paragraph, at) =>
                    at < titles ? null : paragraph.heading ? (
                      <h2 key={at} className="mt-[1.2em] mb-[0.5em] text-center text-[1.25em] leading-tight font-medium">{pieces(paragraph, at)}</h2>
                    ) : (
                      // Paragraphs are marked by an indent, as on a printed page; the first after a heading has none.
                      <p key={at} style={{ textIndent: at === titles || paragraphs[at - 1]?.heading ? 0 : "1.4em" }}>{pieces(paragraph, at)}</p>
                    ),
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto px-8 py-6 text-center">
              {cover(208, 312, "0 18px 40px rgba(0,0,0,.35)")}
              <div className="flex flex-col gap-1">
                <p className="font-reading text-[22px] leading-tight font-medium text-[var(--r-strong)]">{title}</p>
                <p className="text-sm text-[var(--r-muted)]">{byline}</p>
              </div>
              {spokenNow ? <p className="font-reading line-clamp-3 max-w-[60ch] text-[15px] leading-[1.55] italic">{spokenNow}</p> : null}
              {!track.hasText ? <p className="max-w-[50ch] text-sm text-[var(--r-muted)]">This chapter was narrated before read-along existed, so it has no text to follow. Narrate the book again to get it.</p> : null}
            </div>
          )}

          {showText && !following ? (
            <button
              type="button"
              onClick={() => {
                setFollowing(true);
                scrollToVoice(true);
              }}
              className="absolute bottom-6 left-1/2 flex h-11 -translate-x-1/2 cursor-pointer items-center gap-2 rounded-full bg-[var(--r-accent)] pr-[18px] pl-3.5 text-sm font-semibold whitespace-nowrap text-[var(--r-on-accent)] shadow-[0_8px_22px_rgba(0,0,0,.25)]"
            >
              {voiceIs !== "here" ? <Icon path={voiceIs === "above" ? ICONS.up : ICONS.down} size={18} /> : null}
              Back to the voice
            </button>
          ) : null}
        </div>

        {/* Now reading, and how the page looks */}
        <aside className="no-scrollbar hidden w-[340px] shrink-0 flex-col gap-6 overflow-y-auto border-l border-[var(--r-line)] bg-[var(--r-panel)] p-6 lg:flex" aria-label="Now reading">
          <div className="flex gap-4">
            {cover(88, 132, "0 8px 20px rgba(0,0,0,.22)")}
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-xs font-semibold tracking-[0.12em] text-[var(--r-muted)] uppercase">Now reading</p>
              <p className="font-reading text-[19px] leading-[1.2] text-[var(--r-strong)]">{track.title}</p>
              <p className="text-sm text-[var(--r-muted)] tabular-nums">{clock(position)} of {clock(track.seconds)}</p>
              {spokenNow ? <p className="font-reading mt-1.5 line-clamp-3 text-sm leading-[1.45] italic">{spokenNow}</p> : null}
            </div>
          </div>
          <div className="flex flex-col gap-[18px] border-t border-[var(--r-line)] pt-5">
            <h2 className="font-reading text-xl font-medium text-[var(--r-strong)]">Text</h2>
            {textSettings}
          </div>
          <div className="flex flex-col gap-2.5 border-t border-[var(--r-line)] pt-5">
            <h2 className="font-reading text-xl font-medium text-[var(--r-strong)]">Keyboard</h2>
            <dl className="grid grid-cols-[72px_1fr] items-center gap-x-3 gap-y-2 text-sm">
              <dt><kbd>Space</kbd></dt><dd>Play or pause</dd>
              <dt><kbd>Left</kbd></dt><dd>Back 15 seconds</dd>
              <dt><kbd>Right</kbd></dt><dd>Forward 30 seconds</dd>
              <dt><kbd>F</kbd></dt><dd>Follow the voice again</dd>
            </dl>
          </div>
        </aside>
      </div>

      {/* Transport, wide: the chapter, the controls with the position line, then speed and sleep. */}
      <footer className="hidden grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] items-center gap-6 border-t border-[var(--r-line)] bg-[var(--r-panel)] px-8 pt-2.5 pb-3 lg:grid">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="truncate text-[15px] font-semibold text-[var(--r-strong)]">
            {track.title} <span className="font-normal text-[var(--r-muted)]">· {number} of {tracks.length}</span>
          </p>
          <p className="text-[13px] text-[var(--r-muted)]">Tap any sentence to jump there</p>
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-center gap-3">{transport(true)}</div>
          <div className="flex items-center gap-3 text-xs text-[var(--r-muted)] tabular-nums">
            <span>{clock(position)}</span>
            {slider}
            <span>−{clock(track.seconds - position)}</span>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2">
          <label className="flex h-11 items-center gap-2 rounded-xl border border-[var(--r-line)] px-3.5 text-sm">
            <span className="text-[var(--r-muted)]">Speed</span>
            {speedControl}
          </label>
          <label className="flex h-11 min-w-0 items-center gap-2 rounded-xl border border-[var(--r-line)] px-3.5 text-sm" style={{ color: sleep === "off" ? undefined : theme.accent }}>
            <Icon path={ICONS.moon} size={18} />
            {sleepControl}
          </label>
        </div>
      </footer>

      {/* Transport, narrow. */}
      <footer className="flex flex-col gap-2 border-t border-[var(--r-line)] bg-[var(--r-panel)] px-4 pt-2 pb-[18px] lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSheet("chapters")}
            aria-label={`Chapters: ${track.title}, ${number} of ${tracks.length}`}
            className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 text-[15px] font-semibold"
          >
            <Icon path={ICONS.list} size={20} />
            <span className="truncate">{track.title}</span>
            <span className="shrink-0 font-normal text-[var(--r-muted)]">{number} of {tracks.length}</span>
          </button>
          <div className="shrink-0 text-[13px]">{reading}</div>
        </div>
        <div className="flex">{slider}</div>
        <div className="flex justify-between text-xs text-[var(--r-muted)] tabular-nums">
          <span>{clock(position)}</span>
          <span>−{clock(track.seconds - position)} left in chapter</span>
        </div>
        <div className="flex items-center justify-between">
          <label className="relative flex h-14 w-12 shrink-0 cursor-pointer flex-col items-center justify-center gap-0.5">
            <span className="text-[17px] leading-tight font-bold tabular-nums">{prefs.speed}×</span>
            <span className="text-[11px] text-[var(--r-muted)]">Speed</span>
            <span className="absolute inset-0 overflow-hidden opacity-0 [&>select]:h-full [&>select]:w-full">{speedControl}</span>
          </label>
          {transport(false)}
          <label className="relative flex h-14 w-12 shrink-0 cursor-pointer flex-col items-center justify-center gap-0.5" style={{ color: sleep === "off" ? undefined : theme.accent }}>
            <Icon path={ICONS.moon} size={21} />
            <span className="text-[11px] whitespace-nowrap text-[var(--r-muted)]">{SLEEP_SHORT[sleep] ?? "Sleep"}</span>
            <span className="absolute inset-0 overflow-hidden opacity-0 [&>select]:h-full [&>select]:w-full">{sleepControl}</span>
          </label>
        </div>
      </footer>

      {/* On a narrow screen the two side panels open as sheets. */}
      {sheet ? (
        <div className="fixed inset-0 z-30 flex flex-col justify-end bg-[rgba(10,8,6,0.55)] lg:hidden" onClick={() => setSheet(null)}>
          <div
            role="dialog"
            aria-label={sheet === "chapters" ? "Chapters" : "Text settings"}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[80dvh] flex-col rounded-t-[22px] bg-[var(--r-panel)] pt-2.5 pb-5 shadow-[0_-12px_40px_rgba(0,0,0,.35)] ${sheet === "chapters" ? "gap-3 px-3" : "gap-[18px] px-5"}`}
          >
            <div aria-hidden="true" className="h-1 w-10 shrink-0 self-center rounded-full bg-[var(--r-line)]" />
            <div className={`flex items-center justify-between ${sheet === "chapters" ? "px-2" : ""}`}>
              <div className="flex min-w-0 flex-col gap-0.5">
                <h2 className="font-reading text-[22px] font-medium text-[var(--r-strong)]">{sheet === "chapters" ? "Chapters" : "Text"}</h2>
                {sheet === "chapters" ? (
                  <p className="text-[13px] text-[var(--r-muted)]">
                    {tracks.length} {tracks.length === 1 ? "chapter" : "chapters"} · {span(totalSeconds)}
                    {voice ? ` · read by ${voice}` : ""}
                  </p>
                ) : null}
              </div>
              <button type="button" className={`${iconButton} h-11 w-11 bg-[var(--r-panel-2)]`} aria-label="Close" onClick={() => setSheet(null)}><Icon path={ICONS.close} size={20} /></button>
            </div>
            <div className="no-scrollbar min-h-0 overflow-y-auto">
              {sheet === "chapters" ? (
                <>
                  {chapterList}
                  {notice ? <p className="px-3 py-3 text-xs text-[var(--r-muted)]">{notice}</p> : null}
                </>
              ) : (
                textSettings
              )}
            </div>
          </div>
        </div>
      ) : null}

      <audio
        ref={audio}
        src={`/api/audio/${bookId}/${track.index}?v=${track.version}`}
        preload="metadata"
        onLoadedMetadata={(e) => {
          if (pendingSeek.current !== null) e.currentTarget.currentTime = pendingSeek.current;
          pendingSeek.current = null;
          e.currentTarget.playbackRate = prefs.speed;
          if (autoplay.current) void e.currentTarget.play();
          autoplay.current = false;
        }}
        onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
        onSeeked={(e) => setPosition(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          save();
        }}
        onEnded={() => {
          if (sleep === "chapter") setSleep("off");
          else step(1);
        }}
      />
    </div>
  );
}
