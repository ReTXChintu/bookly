"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { fmtMin, voiceName, type Rail, type SearchItem, type StartFacts, type StudioBook } from "@/lib/studio-shared";
import { getJson, reducedMotion } from "../api";
import { SCover } from "../Cover";
import { SIcon } from "../Icons";
import { useStudioStatus } from "../StudioShell";
import { useToast } from "../Toaster";
import { usePlayer } from "../usePlayer";
import { FlowCard } from "./FlowCard";
import { NarrationRail } from "./Rail";

const BADGE_CLASS = { ok: "sx-b-ok", violet: "sx-b-violet", gold: "sx-b-gold", none: "sx-b-none", danger: "sx-b-danger" } as const;

function titleKey(b: { title: string; author: string }) {
  const t = b.title.toLowerCase().split(/[:(]/)[0].replace(/[^a-z0-9]+/g, " ").trim().replace(/^(the|a|an) /, "");
  return `${t}|${b.author.toLowerCase().split(",")[0].trim().split(/\s+/).pop() ?? ""}`;
}

type Flow = { book: StudioBook; step: 1 | 2; tick: number };
type Last = { bookId: string; message: string; facts: StartFacts };

/**
 * The Narrate tab: find a book (its availability shows on every result), then a three-step card
 * gets its text, picks a voice and starts it, while the rail on the right shows the narrator,
 * the queue and what is done.
 */
export function NarrateStudio({ initialPicks, initialRail, initialFlow }: { initialPicks: SearchItem[]; initialRail: Rail; initialFlow?: { book: StudioBook; step: 1 | 2 } }) {
  const router = useRouter();
  const toast = useToast();
  const player = usePlayer();
  const setStatus = useStudioStatus();
  const [picks, setPicks] = useState(initialPicks);
  const [rail, setRail] = useState(initialRail);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const [local, setLocal] = useState<SearchItem[]>([]);
  const [catalogue, setCatalogue] = useState<SearchItem[]>([]);
  const [notices, setNotices] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [flow, setFlow] = useState<Flow | null>(initialFlow ? { ...initialFlow, tick: 1 } : null);
  const [last, setLast] = useState<Last | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const tick = useRef(1);
  const searchSeq = useRef(0);

  // --- the rail: refreshed every ten seconds while the page is visible -------------------------
  const refreshRail = useCallback(async () => {
    try {
      const data = await getJson<Rail & { pipeline: number }>("/admin/api/rail");
      setRail(data);
      setStatus({ narrator: data.narrator, pipeline: data.pipeline });
    } catch {
      // Offline for a moment: the next round tries again.
    }
  }, [setStatus]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshRail();
    }, 10_000);
    return () => clearInterval(timer);
  }, [refreshRail]);

  // --- search ----------------------------------------------------------------------------------------
  useEffect(() => {
    const query = q.trim();
    const seq = ++searchSeq.current;
    if (!query) return;
    const localTimer = window.setTimeout(async () => {
      const data = await getJson<{ items: SearchItem[] }>(`/admin/api/search?scope=local&q=${encodeURIComponent(query)}`).catch(() => ({ items: [] }));
      if (seq === searchSeq.current) setLocal(data.items);
    }, 120);
    const remoteTimer = window.setTimeout(async () => {
      const data = await getJson<{ items: SearchItem[]; notices: string[] }>(`/admin/api/search?scope=catalogue&q=${encodeURIComponent(query)}`).catch(() => ({
        items: [],
        notices: ["The book catalogues did not answer. Your own books are still listed."],
      }));
      if (seq !== searchSeq.current) return;
      setCatalogue(data.items);
      setNotices(data.notices);
      setSearching(false);
    }, 450);
    return () => {
      clearTimeout(localTimer);
      clearTimeout(remoteTimer);
    };
  }, [q]);

  const hasQ = Boolean(q.trim());
  const seen = new Set(local.flatMap((b) => [b.id, titleKey(b)]));
  const results = hasQ ? [...local, ...catalogue.filter((b) => !seen.has(b.id) && !seen.has(titleKey(b)))].slice(0, 14) : picks;
  const active = Math.min(hi, Math.max(0, results.length - 1));

  const onInput = (value: string) => {
    setQ(value);
    setHi(0);
    setLast(null);
    if (value.trim()) setSearching(true);
    else {
      setLocal([]);
      setCatalogue([]);
      setNotices([]);
      setSearching(false);
    }
  };

  const choose = (item: SearchItem) => {
    if (item.manga) {
      router.push(`/admin/library?book=${encodeURIComponent(item.id)}`);
      return;
    }
    openFlow(item, 1);
  };

  const openFlow = (book: StudioBook, step: 1 | 2) => {
    player.stopAll();
    tick.current += 1;
    setFlow({ book, step, tick: tick.current });
    setLast(null);
    window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const n = results.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!n) return;
      const next = e.key === "ArrowDown" ? (active + 1) % n : (active - 1 + n) % n;
      setHi(next);
      document.getElementById(`res-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (n) choose(results[active]);
    } else if (e.key === "Escape" && q) {
      e.preventDefault();
      onInput("");
    }
  };

  const finished = async (facts: StartFacts, message: string) => {
    const bookId = flow?.book.id ?? "";
    setFlow(null);
    setLast({ bookId, message, facts });
    setQ("");
    setLocal([]);
    setCatalogue([]);
    setPicks((list) => list.filter((p) => p.id !== bookId));
    toast(message);
    await refreshRail();
    router.refresh();
    setFlash(bookId);
    window.setTimeout(() => setFlash((f) => (f === bookId ? null : f)), 1800);
    window.setTimeout(() => document.getElementById("narrate-search")?.focus({ preventScroll: true }), 150);
  };

  const showInQueue = (bookId: string) => {
    setFlash(bookId);
    const el = document.getElementById(rail.running?.book.id === bookId ? "h-now" : `qr-${bookId}`);
    el?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    window.setTimeout(() => setFlash((f) => (f === bookId ? null : f)), 1500);
  };

  const lastSub = (() => {
    if (!last) return "";
    if (rail.running?.book.id === last.bookId) return `Narrating now${rail.narrator.laptop ? ", via your laptop" : ` on ${rail.narrator.host}`}`;
    const qi = rail.queue.findIndex((x) => x.book.id === last.bookId);
    if (qi < 0) return "In the pipeline";
    const item = rail.queue[qi];
    const when = item.startsIn === null ? (rail.narrator.laptop && !rail.narrator.live ? "waits for your laptop" : "waits for the current book") : item.startsIn < 1 ? "starts next" : `starts in ~${fmtMin(item.startsIn)}`;
    return `#${qi + 1} · ${voiceName(item.voice)} · ${when}`;
  })();

  const heading = hasQ
    ? results.length
      ? `${results.length} ${results.length === 1 ? "book" : "books"} · ↑ ↓ to move, Enter to choose`
      : searching
        ? "Searching…"
        : "No matches"
    : "On your shelves, not narrated yet";

  return (
    <div className="sx-wrap sx-screen">
      <main className="sx-colL" aria-label="Narrate a book">
        {!flow ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <header className="sx-rise" style={{ ["--i" as string]: 0 }}>
              <p className="sx-eyebrow">Narrate · 3 steps</p>
              <h1 className="sx-disp sx-h1" style={{ marginTop: 8 }}>
                Find a book to narrate
              </h1>
              <p className="sx-lede">Get its text, pick a voice, start. The Mac mini does the rest while you read.</p>
            </header>

            {last ? (
              <div className="sx-done-card" role="status">
                <span className="sx-ok-i">
                  <SIcon name="check" strokeWidth={2.4} />
                </span>
                <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                  <p style={{ font: "700 15px/1.4 var(--font-manrope)" }}>{last.message}</p>
                  <p className="sx-muted">{lastSub}</p>
                </div>
                <button type="button" className="sx-btn sx-btn-sm" onClick={() => showInQueue(last.bookId)}>
                  Show in queue
                </button>
                <button
                  type="button"
                  className="sx-btn sx-btn-sm sx-btn-gold"
                  onClick={() => {
                    setLast(null);
                    document.getElementById("narrate-search")?.focus();
                  }}
                >
                  Narrate another
                </button>
              </div>
            ) : null}

            <div className="sx-search sx-rise" style={{ ["--i" as string]: 1 }}>
              <label htmlFor="narrate-search" className="sx-vh">
                Find a book to narrate
              </label>
              <SIcon name="search" className="sx-s-ico" strokeWidth={2} />
              <input
                id="narrate-search"
                className="sx-sinput"
                type="text"
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls="res-list"
                aria-activedescendant={results.length ? `res-${active}` : undefined}
                aria-autocomplete="list"
                aria-describedby="search-help"
                autoComplete="off"
                spellCheck={false}
                placeholder="Title or author"
                value={q}
                onChange={(e) => onInput(e.target.value)}
                onKeyDown={onKey}
              />
              {hasQ ? (
                <button type="button" className="sx-s-clear" aria-label="Clear search" onClick={() => onInput("")}>
                  <SIcon name="close" />
                </button>
              ) : null}
              <span className="sx-s-keys" aria-hidden="true">
                <kbd>↑</kbd>
                <kbd>↓</kbd>
                <kbd>Enter</kbd>
              </span>
              <p id="search-help" className="sx-vh">
                Results appear as you type. Use the up and down arrows to move and Enter to choose.
              </p>
            </div>

            <p className="sx-eyebrow sx-list-h" aria-live="polite">
              {heading}
            </p>

            {!hasQ && results.length ? (
              <div id="res-list" className="sx-picks" role="listbox" aria-label="On your shelves, not narrated yet">
                {results.map((r, i) => (
                  <button
                    key={r.id}
                    type="button"
                    id={`res-${i}`}
                    role="option"
                    aria-selected={i === active}
                    className={`sx-pick ${i === active ? "sx-hi" : ""}`}
                    style={{ ["--i" as string]: i }}
                    onClick={() => choose(r)}
                  >
                    <SCover book={r} w={58} h={87} sm />
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <span className="sx-eyebrow" style={{ display: "block", marginBottom: 4 }}>
                        {r.shelf ?? "In your library"}
                      </span>
                      <span className="sx-pt">{r.title}</span>
                      <span className="sx-pa">{r.author}</span>
                      <span className="sx-badges">
                        {r.badges.map((b) => (
                          <span key={b.text} className={`sx-pill ${BADGE_CLASS[b.tone]}`}>
                            {b.text}
                          </span>
                        ))}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            {!hasQ && !results.length ? (
              <div className="sx-empty" role="status">
                <SIcon name="book" strokeWidth={1.6} />
                <p className="sx-disp" style={{ fontSize: 22 }}>
                  Every book on your shelves has audio
                </p>
                <p className="sx-muted" style={{ maxWidth: 420 }}>
                  Search above for another book: your shelves first, then Google Books and Open Library.
                </p>
              </div>
            ) : null}

            {hasQ && (results.length || searching) ? (
              <div id="res-list" className="sx-results" role="listbox" aria-label="Books matching your search">
                {results.map((r, i) => (
                  <button
                    key={r.id}
                    type="button"
                    id={`res-${i}`}
                    role="option"
                    aria-selected={i === active}
                    className={`sx-res ${i === active ? "sx-hi" : ""}`}
                    style={{ ["--i" as string]: i }}
                    onClick={() => choose(r)}
                  >
                    <SCover book={r} w={46} h={69} sm typoStyle={{ fontSize: 8, padding: 4 }} />
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <span className="sx-rt">{r.title}</span>
                      <span className="sx-ra">
                        {r.author}
                        {r.year ? ` · ${r.year}` : ""}
                        {r.local ? ` · ${r.shelf ?? "In your library"}` : ""}
                      </span>
                      <span className="sx-badges">
                        {r.badges.map((b) => (
                          <span key={b.text} className={`sx-pill ${BADGE_CLASS[b.tone]}`}>
                            {b.text}
                          </span>
                        ))}
                      </span>
                    </span>
                    <span className="sx-go">
                      <kbd className="sx-enter">Enter</kbd>
                      <SIcon name="right" strokeWidth={2} />
                    </span>
                  </button>
                ))}
                {searching
                  ? [0, 1, 2].map((k) => (
                      <div key={`sk${k}`} className="sx-skrow" aria-hidden="true">
                        <div className="sx-sk" style={{ width: 46, height: 69, borderRadius: 6 }} />
                        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
                          <div className="sx-sk" style={{ width: `${48 - k * 6}%`, height: 16 }} />
                          <div className="sx-sk" style={{ width: "30%", height: 12 }} />
                          <div className="sx-sk" style={{ width: "22%", height: 18, borderRadius: 999 }} />
                        </div>
                      </div>
                    ))
                  : null}
              </div>
            ) : null}

            {hasQ && notices.length ? (
              <p className="sx-muted" role="status">
                {notices.join(" ")}
              </p>
            ) : null}

            {hasQ && !searching && !results.length ? (
              <div className="sx-empty" role="status">
                <SIcon name="search" strokeWidth={1.6} />
                <p className="sx-disp" style={{ fontSize: 22 }}>
                  Nothing called “{q.trim()}”
                </p>
                <p className="sx-muted" style={{ maxWidth: 420 }}>
                  Bookly searched your shelves, Google Books and Open Library. Try a shorter word, or the author’s surname.
                </p>
                <button type="button" className="sx-btn sx-btn-sm" onClick={() => onInput("")}>
                  Clear the search
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <FlowCard
            key={`${flow.book.id}:${flow.tick}`}
            book={flow.book}
            initialStep={flow.step}
            rail={rail}
            onDone={(facts, message) => void finished(facts, message)}
            onClose={() => {
              player.stopAll();
              setFlow(null);
              window.setTimeout(() => document.getElementById("narrate-search")?.focus({ preventScroll: true }), 60);
            }}
          />
        )}
      </main>

      <NarrationRail rail={rail} flash={flash} onChanged={() => void refreshRail()} onChoose={(book) => openFlow(book, 1)} />
    </div>
  );
}
