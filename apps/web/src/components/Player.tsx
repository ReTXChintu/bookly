"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Cover } from "@/components/BookCard";
import { PREFS_KEY, SLEEPS, SPEEDS, usePlayer, type PlayerTrack } from "@/components/reader/AudioProvider";
import { CoverGlow } from "@/components/reader/CoverGlow";
import { Equalizer, Glyph } from "@/components/reader/Glyph";

export type { PlayerTrack };

type Props = {
  bookId: string;
  title: string;
  author: string;
  coverUrl?: string;
  /** The narrator's name, for "Read by Heart". */
  voice?: string;
  tracks: PlayerTrack[];
  start?: { track: number; position: number };
  /** A chapter picked on the book page: start there and play. */
  track?: number;
  /** Shown while more tracks are still being narrated. */
  notice?: string;
};

/** One paragraph of a track as services/tts/job.py writes it: [char start, char end, seconds start, seconds end]. */
type Paragraph = { text: string; heading?: boolean; sentences: [number, number, number, number][]; words?: [number, number, number, number][] };
type TrackText = { paragraphs: Paragraph[] };
type Sentence = { paragraph: number; from: number; to: number; start: number; end: number; words: [number, number, number, number][] };

// The read-along page's colours: the night of the app, or a warmer page for long reading.
const PAGES = {
  night: { label: "Night", bg: "#121422", ink: "#e9e4da", past: "#b7b4c9", strong: "#f4efe6", band: "rgba(169,155,255,0.16)", word: "#ffffff", head: "#8c8aa3" },
  sepia: { label: "Sepia", bg: "#f1e6d0", ink: "#3b2d1e", past: "#735f45", strong: "#22160a", band: "rgba(120,100,230,0.18)", word: "#120d08", head: "#66533b" },
  paper: { label: "Paper", bg: "#f7f4ee", ink: "#1f1b16", past: "#6f675b", strong: "#120d08", band: "rgba(120,100,230,0.16)", word: "#000000", head: "#665e52" },
} as const;
type PageId = keyof typeof PAGES;
const SIZES = [17, 19, 21, 23, 25];
const SPACINGS = [1.55, 1.7, 1.9];
type Prefs = { page: PageId; size: number; spacing: number };

function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return {
      page: saved.page && saved.page in PAGES ? saved.page : "night",
      size: SIZES.includes(saved.size ?? 0) ? saved.size! : 21,
      spacing: SPACINGS.includes(saved.spacing ?? 0) ? saved.spacing! : 1.7,
    };
  } catch {
    return { page: "night", size: 21, spacing: 1.7 };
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

/** The last item that has started by `time`: -1 before the first. */
function lastStarted(starts: number[], time: number): number {
  let low = 0;
  let high = starts.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= time + 0.05) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/** The sentence being spoken at `time`, and the word in it. */
function locate(sentences: Sentence[], starts: number[], time: number): { s: number; w: number } {
  const s = lastStarted(starts, time);
  if (s < 0) return { s, w: -1 };
  const sentence = sentences[s];
  let w = -1;
  if (time <= sentence.end + 0.4) sentence.words.forEach((word, i) => word[2] <= time + 0.02 && (w = i));
  return { s, w };
}

const chip = (on: boolean) =>
  `min-h-11 rounded-full px-3.5 text-[13px] font-bold transition hover:brightness-125 active:scale-[0.97] ${on ? "bg-violet text-violet-contrast" : "bg-surface-2 text-body"}`;

/**
 * The listening page: the cover, the controls and the chapters beside the book's own text, the
 * sentence being spoken lit in violet and its word underlined in gold, the text following the
 * voice. Playback itself lives in the app's PlayerProvider, so it carries on on other pages.
 */
export default function Player({ bookId, title, author, coverUrl, voice, tracks, start, track: requested, notice }: Props) {
  const player = usePlayer();
  const { load } = player;
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [loaded, setLoaded] = useState<{ key: string; text: TrackText | null } | null>(null);
  const [live, setLive] = useState<{ s: number; w: number }>({ s: -1, w: -1 });
  // Following: the text scrolls by itself to keep the spoken sentence in view.
  const [following, setFollowing] = useState(true);
  const [voiceIs, setVoiceIs] = useState<"above" | "below" | "here">("here");
  const [settings, setSettings] = useState(false);
  const pane = useRef<HTMLDivElement>(null);

  // Make this book the one playing (it carries on if it already is). A chapter asked for in the
  // address is started once, not again when the page refreshes.
  const asked = useRef<number | undefined>(undefined);
  useEffect(() => {
    const jump = requested !== undefined && asked.current !== requested;
    asked.current = requested;
    load({ bookId, title, author, coverUrl, voice, tracks }, start, jump ? { track: requested, play: true } : {});
  }, [load, bookId, title, author, coverUrl, voice, tracks, start, requested]);

  const mine = player.book?.bookId === bookId;
  const track = (mine ? player.track : null) ?? tracks.find((t) => t.index === start?.track) ?? tracks[0];
  const position = mine ? player.position : start?.track === track.index ? start.position : 0;
  const playing = mine && player.playing;
  const page = PAGES[prefs.page];

  const update = useCallback((change: Partial<Prefs>) => {
    setPrefs((before) => {
      const next = { ...before, ...change };
      try {
        const kept = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Record<string, unknown>;
        localStorage.setItem(PREFS_KEY, JSON.stringify({ ...kept, ...next }));
      } catch {
        // Private browsing: the choice lasts for this visit only.
      }
      return next;
    });
  }, []);

  // --- the track's text ---------------------------------------------------------------
  const textKey = `${track.index}:${track.version}`;
  const text = loaded?.key === textKey ? loaded.text : null;
  const loadingText = track.hasText && loaded?.key !== textKey;

  useEffect(() => {
    if (!track.hasText) return;
    let cancelled = false;
    fetch(`/api/audio/${encodeURIComponent(bookId)}/${track.index}/text?v=${track.version}`)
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
        paragraph.sentences.map(([from, to, startsAt, endsAt]) => ({
          paragraph: number,
          from,
          to,
          start: startsAt,
          end: endsAt,
          words: (paragraph.words ?? []).filter(([a]) => a >= from && a < to),
        })),
      ),
    [text],
  );
  const starts = useMemo(() => sentences.map((sentence) => sentence.start), [sentences]);

  // While playing, follow the voice every frame (the audio element reports its time only about four
  // times a second); paused, the place comes from the saved position.
  useEffect(() => {
    const el = player.audio.current;
    if (!playing || !el || sentences.length === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const tick = () => {
      const at = locate(sentences, starts, el.currentTime);
      setLive((before) => (before.s === at.s && before.w === at.w ? before : at));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, sentences, starts, player.audio]);
  const still = useMemo(() => locate(sentences, starts, position), [sentences, starts, position]);
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const at = playing && !reduced ? live : still;

  const scrollToVoice = useCallback((glide: boolean) => {
    const box = pane.current;
    const spoken = box?.querySelector<HTMLElement>("[data-now='true']");
    if (!box || !spoken) return;
    const top = spoken.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight / 2 + spoken.offsetHeight / 2;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: Math.max(0, top), behavior: glide && !calm ? "smooth" : "auto" });
  }, []);

  useEffect(() => {
    if (following) scrollToVoice(true);
  }, [at.s, following, sentences, prefs.size, prefs.spacing, scrollToVoice]);

  // Scrolling by hand stops the text following; the voice and the highlight carry on.
  useEffect(() => {
    const box = pane.current;
    if (!box) return;
    const letGo = () => setFollowing(false);
    const onKey = (event: KeyboardEvent) => ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key) && letGo();
    const onScroll = () => {
      const spoken = box.querySelector<HTMLElement>("[data-now='true']");
      if (!spoken) return;
      const frame = box.getBoundingClientRect();
      const where = spoken.getBoundingClientRect();
      setVoiceIs(where.bottom < frame.top ? "above" : where.top > frame.bottom ? "below" : "here");
    };
    box.addEventListener("wheel", letGo, { passive: true });
    box.addEventListener("touchmove", letGo, { passive: true });
    box.addEventListener("keydown", onKey);
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      box.removeEventListener("wheel", letGo);
      box.removeEventListener("touchmove", letGo);
      box.removeEventListener("keydown", onKey);
      box.removeEventListener("scroll", onScroll);
    };
  }, []);

  const follow = () => {
    setFollowing(true);
    scrollToVoice(true);
  };

  // A new chapter starts at the top of its text.
  useEffect(() => {
    pane.current?.scrollTo({ top: 0 });
  }, [track.index]);

  // --- controls ----------------------------------------------------------------------------
  const { toggle, seek, step, goTo, setSpeed, setSleep, audio } = player;
  /** Back 15 s and forward 30 s land on the start of the sentence at the new time. */
  const skip = (seconds: number) => {
    const el = audio.current;
    if (!el) return;
    const target = el.currentTime + seconds;
    const s = lastStarted(starts, target);
    seek(s >= 0 && target < (el.duration || Infinity) ? sentences[s].start : target);
    setFollowing(true);
  };
  const play = () => {
    if (!mine) load({ bookId, title, author, coverUrl, voice, tracks }, start, { play: true });
    else toggle();
  };

  // Space, the arrows and F, as listed beside the controls.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || (target && /^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(target.tagName))) return;
      if (event.key === " ") {
        event.preventDefault();
        play();
      } else if (event.key === "ArrowLeft") skip(-15);
      else if (event.key === "ArrowRight") skip(30);
      else if (event.key.toLowerCase() === "f") follow();
      else if (event.key === "Escape") setSettings(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const number = tracks.findIndex((t) => t.index === track.index) + 1;
  const totalSeconds = tracks.reduce((sum, t) => sum + t.seconds, 0);
  const heard = tracks.slice(0, number - 1).reduce((sum, t) => sum + t.seconds, 0) + Math.min(position, track.seconds);
  const sleepLabel = player.sleep === "off" ? "off" : player.sleep === "chapter" ? "stops at the end of this chapter" : `stops after ${player.sleep} min`;
  const paragraphs = text?.paragraphs ?? [];
  const firstOf = useMemo(() => {
    const first: number[] = [];
    sentences.forEach((sentence, i) => first[sentence.paragraph] ??= i);
    return first;
  }, [sentences]);

  /** One paragraph cut into its sentences, so each can be lit and pressed to jump there. */
  const pieces = (paragraph: Paragraph, p: number) => {
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    for (let i = firstOf[p] ?? sentences.length; i < sentences.length && sentences[i].paragraph === p; i++) {
      const sentence = sentences[i];
      if (sentence.from > cursor) parts.push(paragraph.text.slice(cursor, sentence.from));
      const now = i === at.s;
      const word = now && at.w >= 0 ? sentence.words[at.w] : undefined;
      parts.push(
        <span
          key={i}
          data-now={now ? "true" : undefined}
          onClick={() => {
            seek(sentence.start + 0.01, true);
            setFollowing(true);
          }}
          className="sent"
          style={{ backgroundColor: now ? page.band : "transparent", color: now ? page.strong : at.s >= 0 && i < at.s ? page.past : page.ink }}
        >
          {word ? (
            <>
              {paragraph.text.slice(sentence.from, word[0])}
              <span className="word-now" style={{ color: page.word }}>{paragraph.text.slice(word[0], word[1])}</span>
              {paragraph.text.slice(word[1], sentence.to)}
            </>
          ) : (
            paragraph.text.slice(sentence.from, sentence.to)
          )}
        </span>,
      );
      cursor = sentence.to;
    }
    if (cursor < paragraph.text.length) parts.push(paragraph.text.slice(cursor));
    return parts;
  };

  const sizeAt = SIZES.indexOf(prefs.size);
  return (
    <div className="screen px-4 pt-5 pb-10 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/book/${encodeURIComponent(bookId)}`} className="inline-flex min-h-11 items-center gap-2 rounded-full pr-3.5 pl-2 text-sm font-bold text-body transition hover:text-foreground">
          <Glyph name="left" size={20} />
          {title}
        </Link>
        <p className="text-xs font-extrabold tracking-[0.14em] text-violet uppercase">Listening · read along</p>
      </div>

      <div className="mt-3.5 flex flex-col gap-9 lg:grid lg:grid-cols-[minmax(340px,520px)_minmax(0,1fr)] lg:items-start lg:gap-x-10 lg:gap-y-7">
        <section aria-label="Player" className="flex w-full max-w-[560px] min-w-0 flex-col items-center self-center text-center lg:col-start-1 lg:row-start-1">
          <div className="rise relative mt-2.5 w-[min(300px,58vw)]">
            <CoverGlow url={coverUrl} seed={title} opacity={playing ? 0.85 : 0.6} />
            <Cover book={{ title, coverUrl, authors: [author] }} size="lg" className="relative" />
          </div>
          <h1 className="rise mt-7 font-display text-[clamp(28px,3vw,40px)] leading-tight font-semibold tracking-[-0.02em]" style={{ "--i": 1 } as CSSProperties}>
            {track.title}
          </h1>
          <p className="rise mt-1.5 text-[15px] text-body" style={{ "--i": 2 } as CSSProperties}>
            {title}
            {author ? ` · ${author}` : ""} · {number} of {tracks.length}
          </p>
          <span className="rise mt-3 inline-flex items-center gap-2 rounded-full bg-violet-soft px-3.5 py-1.5 text-[13px] font-bold text-violet" style={{ "--i": 3 } as CSSProperties}>
            <Equalizer on={playing} height={12} />
            {voice ? `Read by ${voice}` : "Narrated"}
          </span>

          <div className="rise mt-6 w-full" style={{ "--i": 4 } as CSSProperties}>
            <label htmlFor="position" className="sr-only">Position in this chapter</label>
            <input
              id="position"
              className="rng"
              type="range"
              min={0}
              max={track.seconds}
              step={0.1}
              value={Math.min(position, track.seconds)}
              onChange={(e) => seek(Number(e.target.value))}
              disabled={!mine}
            />
            <div className="flex justify-between text-[13px] text-muted tabular-nums">
              <span>{clock(position)}</span>
              <span>−{clock(Math.max(0, track.seconds - position))}</span>
            </div>
          </div>

          <div className="rise mt-3 flex items-center justify-center gap-3 sm:gap-5" style={{ "--i": 5 } as CSSProperties}>
            <button type="button" onClick={() => step(-1)} disabled={!mine || number <= 1} aria-label="Previous chapter" className="grid h-11 w-11 place-items-center rounded-full text-body transition hover:bg-surface-2 hover:text-foreground disabled:opacity-40">
              <Glyph name="prev" size={20} />
            </button>
            <button type="button" onClick={() => skip(-15)} disabled={!mine} aria-label="Back 15 seconds" className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-white/14 bg-surface text-foreground transition hover:brightness-125 active:scale-[0.97] disabled:opacity-50">
              <Glyph name="back15" size={22} />
              <span aria-hidden="true" className="text-[10px] leading-none font-extrabold">15</span>
            </button>
            <div className="relative h-[88px] w-[88px]">
              {playing ? (
                <>
                  <span aria-hidden="true" className="absolute inset-0 rounded-full border-2 border-violet" style={{ animation: "pulse-ring 1.8s ease-out infinite" }} />
                  <svg aria-hidden="true" viewBox="0 0 100 100" className="absolute -inset-2.5 h-[108px] w-[108px]" style={{ animation: "spin 9s linear infinite" }}>
                    <circle cx="50" cy="50" r="48" fill="none" stroke="var(--violet)" strokeWidth="1.5" strokeDasharray="3 9" strokeLinecap="round" opacity="0.7" />
                  </svg>
                </>
              ) : null}
              <button
                type="button"
                onClick={play}
                aria-label={playing ? "Pause" : "Play"}
                className="relative grid h-[88px] w-[88px] place-items-center rounded-full bg-violet text-violet-contrast shadow-[0_18px_44px_-12px_rgba(169,155,255,.75)] transition hover:brightness-110 active:scale-[0.97]"
              >
                <Glyph name={playing ? "pause" : "play"} size={34} />
              </button>
            </div>
            <button type="button" onClick={() => skip(30)} disabled={!mine} aria-label="Forward 30 seconds" className="flex h-14 w-14 flex-col items-center justify-center rounded-full border border-white/14 bg-surface text-foreground transition hover:brightness-125 active:scale-[0.97] disabled:opacity-50">
              <Glyph name="fwd30" size={22} />
              <span aria-hidden="true" className="text-[10px] leading-none font-extrabold">30</span>
            </button>
            <button type="button" onClick={() => step(1)} disabled={!mine || number >= tracks.length} aria-label="Next chapter" className="grid h-11 w-11 place-items-center rounded-full text-body transition hover:bg-surface-2 hover:text-foreground disabled:opacity-40">
              <Glyph name="next" size={20} />
            </button>
          </div>

        </section>

        <section aria-labelledby="read-along" className="relative min-w-0 overflow-hidden rounded-[20px] border border-border lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1" style={{ background: page.bg }}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface px-[22px] py-4">
            <div className="min-w-0">
              <h2 id="read-along" className="eyebrow">Read along · {track.title}</h2>
              <p className="mt-0.5 text-[13px] text-muted">Tap any sentence to jump there.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={following}
                onClick={() => (following ? setFollowing(false) : follow())}
                className={`min-h-10 rounded-full border px-3.5 text-[13px] font-bold transition hover:brightness-125 ${
                  following ? "border-[rgba(169,155,255,0.5)] bg-violet-soft text-violet" : "border-white/14 text-body"
                }`}
              >
                {following ? "Auto-scroll on" : "Auto-scroll off"}
              </button>
              <button
                type="button"
                aria-expanded={settings}
                aria-controls="text-settings"
                aria-label="Text settings"
                onClick={() => setSettings((v) => !v)}
                className="grid h-10 w-10 place-items-center rounded-full border border-white/14 font-reading text-base font-medium text-body transition hover:brightness-125"
              >
                Aa
              </button>
            </div>
            {settings ? (
              <div id="text-settings" className="rise flex w-full flex-wrap items-center gap-x-6 gap-y-3 pt-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-muted">Size</span>
                  <button type="button" aria-label="Smaller text" disabled={sizeAt <= 0} onClick={() => update({ size: SIZES[sizeAt - 1] })} className="h-10 w-10 rounded-full bg-surface-2 font-reading text-sm disabled:opacity-40">
                    A
                  </button>
                  <span className="w-10 text-center text-xs text-body tabular-nums">{prefs.size}px</span>
                  <button type="button" aria-label="Larger text" disabled={sizeAt >= SIZES.length - 1} onClick={() => update({ size: SIZES[sizeAt + 1] })} className="h-10 w-10 rounded-full bg-surface-2 font-reading text-xl disabled:opacity-40">
                    A
                  </button>
                </div>
                <div role="group" aria-label="Line spacing" className="flex items-center gap-1.5">
                  <span className="mr-1 text-xs font-bold text-muted">Spacing</span>
                  {SPACINGS.map((spacing, i) => (
                    <button key={spacing} type="button" aria-pressed={prefs.spacing === spacing} onClick={() => update({ spacing })} className={chip(prefs.spacing === spacing)}>
                      {["Compact", "Normal", "Open"][i]}
                    </button>
                  ))}
                </div>
                <div role="group" aria-label="Page colour" className="flex items-center gap-1.5">
                  <span className="mr-1 text-xs font-bold text-muted">Page</span>
                  {(Object.keys(PAGES) as PageId[]).map((id) => (
                    <button key={id} type="button" aria-pressed={prefs.page === id} onClick={() => update({ page: id })} className={chip(prefs.page === id)}>
                      {PAGES[id].label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          <div
            ref={pane}
            tabIndex={0}
            aria-label="Book text"
            className="thin-scroll relative h-[70vh] min-h-[420px] overflow-y-auto px-[clamp(18px,3vw,44px)] pt-[22px] pb-[30vh] outline-none"
          >
            {loadingText ? (
              <div role="status" aria-label="Loading the text" className="pt-2">
                <div className="sk h-3 w-[30%] rounded-md" />
                {[96, 90, 93, 60, 94, 88, 72].map((width, i) => (
                  <div key={i} className={`sk h-5 rounded-md ${i === 4 ? "mt-[30px]" : i === 0 ? "mt-6" : "mt-3.5"}`} style={{ width: `${width}%` }} />
                ))}
              </div>
            ) : null}
            {!track.hasText ? (
              <p className="text-[15px]" style={{ color: page.past }}>This chapter was narrated before read-along existed, so it has no text to follow. Narrate the book again in Admin to get it.</p>
            ) : !loadingText && !text ? (
              <p className="text-[15px] text-danger">The read-along text could not be loaded. The narration still plays.</p>
            ) : null}
            {paragraphs.map((paragraph, p) =>
              paragraph.heading ? (
                <p
                  key={p}
                  className="mt-5 mb-3.5 text-xs font-extrabold tracking-[0.14em] uppercase transition-colors duration-300"
                  style={{ color: at.s >= 0 && sentences[at.s]?.paragraph === p ? "var(--accent)" : page.head }}
                >
                  {pieces(paragraph, p)}
                </p>
              ) : (
                <p key={p} className="mb-[22px] font-reading" style={{ fontSize: prefs.size, lineHeight: prefs.spacing, color: page.ink }}>
                  {pieces(paragraph, p)}
                </p>
              ),
            )}
          </div>
          {!following && text ? (
            <button
              type="button"
              onClick={follow}
              className="absolute bottom-5 left-1/2 flex h-11 -translate-x-1/2 items-center gap-2 rounded-full bg-violet pr-[18px] pl-3.5 text-sm font-bold whitespace-nowrap text-violet-contrast shadow-[0_8px_22px_rgba(0,0,0,.35)] transition hover:brightness-110"
            >
              {voiceIs !== "here" ? <Glyph name={voiceIs === "above" ? "up" : "down"} size={18} /> : null}
              Back to the voice
            </button>
          ) : null}
        </section>

        <div className="rise flex w-full max-w-[560px] flex-col gap-4 text-left lg:col-start-1 lg:row-start-2" style={{ "--i": 6 } as CSSProperties}>
          <div>
            <p className="mb-2 text-[11px] font-extrabold tracking-[0.14em] text-muted uppercase">Speed</p>
            <div role="group" aria-label="Playback speed" className="flex flex-wrap gap-1.5">
              {SPEEDS.map((speed) => (
                <button key={speed} type="button" aria-pressed={player.speed === speed} onClick={() => setSpeed(speed)} className={`${chip(player.speed === speed)} min-w-14`}>
                  {speed}×
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-[11px] font-extrabold tracking-[0.14em] text-muted uppercase">
              Sleep timer · <span className="font-semibold tracking-[0.04em] text-body normal-case">{sleepLabel}</span>
            </p>
            <div role="group" aria-label="Sleep timer" className="flex flex-wrap gap-1.5">
              {SLEEPS.map((sleep) => (
                <button key={sleep.id} type="button" aria-pressed={player.sleep === sleep.id} onClick={() => setSleep(sleep.id)} className={chip(player.sleep === sleep.id)}>
                  {sleep.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <p className="text-[11px] font-extrabold tracking-[0.14em] text-muted uppercase">Chapters · {span(totalSeconds)}</p>
              <span className="text-xs text-muted tabular-nums">
                {Math.round((heard / totalSeconds) * 100)}% · {span(totalSeconds - heard)} left
              </span>
            </div>
            <ol aria-label="Chapters" className="thin-scroll max-h-[280px] overflow-y-auto rounded-[14px] border border-border bg-surface p-1.5">
              {tracks.map((t, i) => {
                const on = t.index === track.index;
                return (
                  <li key={t.index}>
                    <button
                      type="button"
                      onClick={() => (mine ? goTo(t.index) : load({ bookId, title, author, coverUrl, voice, tracks }, start, { track: t.index, play: true }))}
                      aria-current={on ? "true" : undefined}
                      className={`flex min-h-[46px] w-full items-center gap-3 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-surface-2 ${on ? "bg-violet-soft" : ""}`}
                    >
                      <span className="w-6 text-xs font-bold text-muted tabular-nums">{i + 1}</span>
                      <span className={`min-w-0 flex-1 truncate text-sm ${on ? "font-bold text-violet" : "font-semibold text-foreground"}`}>{t.title}</span>
                      {on ? <Equalizer on={playing} height={12} /> : null}
                      <span className="text-xs text-muted tabular-nums">{clock(t.seconds)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            {notice ? <p className="mt-2 text-xs text-muted">{notice}</p> : null}
          </div>
          <dl className="hidden grid-cols-[72px_1fr] items-center gap-x-3 gap-y-2 text-sm text-body lg:grid">
            <dt><kbd>Space</kbd></dt>
            <dd>Play or pause</dd>
            <dt><kbd>Left</kbd></dt>
            <dd>Back 15 seconds</dd>
            <dt><kbd>Right</kbd></dt>
            <dd>Forward 30 seconds</dd>
            <dt><kbd>F</kbd></dt>
            <dd>Follow the voice again</dd>
          </dl>
        </div>
      </div>
    </div>
  );
}
