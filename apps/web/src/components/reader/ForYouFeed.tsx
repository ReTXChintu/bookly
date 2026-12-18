"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Cover } from "@/components/BookCard";
import { Glyph } from "@/components/reader/Glyph";
import { RatingLine } from "@/components/reader/RatingLine";
import { useToast } from "@/components/reader/Toaster";
import { useCoverColor } from "@/components/reader/useCoverColor";
import type { FeedItem, FeedPage, Vote } from "@/lib/feed";

const FOR_YOU = "for-you";

type Row =
  | { kind: "card"; key: string; item: FeedItem; i: number }
  | { kind: "divider"; key: string; eyebrow: string; title: string; sub: string }
  | { kind: "strip"; key: string; forId: string; title: string; picks: FeedItem[] };

function dividerRow(text: string, key: string, choice: string, round: number): Row {
  if (text.startsWith("Beyond ")) {
    const genre = text.slice("Beyond ".length);
    return { kind: "divider", key, eyebrow: `That’s every ${genre} pick for now`, title: text, sub: "The feed carries on with the rest of your taste." };
  }
  return {
    kind: "divider",
    key,
    eyebrow: `You’ve seen everything found so far · round ${round}`,
    title: text,
    sub: choice === FOR_YOU ? "Everything you haven’t rated yet, ranked again by your latest thumbs." : "The books you haven’t rated yet, ranked again by your latest thumbs.",
  };
}

async function getPage(choice: string, cursor: string | null): Promise<FeedPage> {
  const params = new URLSearchParams({ genre: choice });
  if (cursor) params.set("cursor", cursor);
  const response = await fetch(`/api/v1/feed?${params}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`Feed ${response.status}`);
  return (await response.json()) as FeedPage;
}

function sendVote(bookId: string, vote: Vote | null, extra: { cursor?: string | null; picks?: boolean } = {}) {
  return fetch("/api/v1/feed/vote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bookId, vote, ...extra }),
  }).then((response) => (response.ok ? (response.json() as Promise<{ ok: true; picks?: FeedItem[] }>) : Promise.reject(new Error(String(response.status)))));
}

function Skeleton() {
  return (
    <div aria-hidden="true" className="rounded-[20px] border border-border bg-surface px-3 pt-3 pb-3.5">
      <div className="sk aspect-[2/3] w-full rounded-[10px]" />
      <div className="sk mt-3.5 h-4 w-[85%] rounded-md" />
      <div className="sk mt-2.5 h-3 w-[55%] rounded-md" />
      <div className="sk mt-2.5 h-3 w-[70%] rounded-md" />
      <div className="mt-3.5 flex gap-2">
        <div className="sk h-11 w-11 rounded-full" />
        <div className="sk h-11 w-11 rounded-full" />
      </div>
    </div>
  );
}

function FeedCard({
  row,
  vote,
  leaving,
  onLike,
  onDislike,
}: {
  row: Extract<Row, { kind: "card" }>;
  vote: Vote | null;
  leaving: boolean;
  onLike: () => void;
  onDislike: () => void;
}) {
  const { book, reason, rating } = row.item;
  const colour = useCoverColor(book.coverUrl, book.title);
  const liked = vote === "up";
  const author = book.authors[0] ?? "Unknown author";
  return (
    <article
      className="fcard flex min-w-0 flex-col rounded-[20px] border border-border bg-surface px-3 pt-3 pb-3.5"
      style={{
        animation: leaving ? "collapse .3s cubic-bezier(.4,0,.2,1) forwards" : `rise .52s cubic-bezier(.2,.8,.2,1) ${row.i * 60}ms backwards`,
      }}
    >
      <Link href={`/book/${encodeURIComponent(book.id)}`} aria-label={`Open ${book.title}, by ${author}`} className="tilt relative block text-left">
        <span className="fglow" aria-hidden="true" style={{ background: `radial-gradient(closest-side, ${colour}, ${colour} 38%, transparent)` }} />
        <Cover book={book} className="relative" />
        <span className="relative mt-3 line-clamp-2 font-display text-[17px] leading-[1.22] font-semibold tracking-[-0.01em] text-foreground">{book.title}</span>
        <span className="relative mt-0.5 block truncate text-[13px] text-body">{author}</span>
      </Link>
      <RatingLine rating={rating} className="mt-2" />
      <span className="mt-1.5 block text-[13px] leading-[1.4] text-violet">{reason}</span>
      <span className="mt-auto flex gap-2 pt-3">
        <button
          type="button"
          onClick={onLike}
          aria-pressed={liked}
          aria-label={`Like ${book.title}`}
          className={`relative grid h-11 w-11 place-items-center rounded-full border transition hover:border-accent active:scale-[0.97] ${
            liked ? "border-[rgba(245,181,68,0.6)] bg-accent-soft text-accent" : "border-white/14 text-body"
          }`}
        >
          {liked ? <span aria-hidden="true" className="absolute -inset-px rounded-full border-2 border-accent opacity-0" style={{ animation: "burst .6s ease-out" }} /> : null}
          <Glyph name="thumbUp" size={19} fill={liked ? "var(--accent)" : "none"} style={{ animation: liked ? "pop .45s cubic-bezier(.2,.8,.2,1)" : undefined }} />
        </button>
        <button
          type="button"
          onClick={onDislike}
          aria-pressed={leaving}
          aria-label={`Not for me: ${book.title}`}
          className="grid h-11 w-11 place-items-center rounded-full border border-white/14 text-body transition hover:border-danger hover:text-danger active:scale-[0.97]"
        >
          <Glyph name="thumbDown" size={19} />
        </button>
      </span>
    </article>
  );
}

function StripPick({ item, i }: { item: FeedItem; i: number }) {
  const colour = useCoverColor(item.book.coverUrl, item.book.title);
  const author = item.book.authors[0] ?? "Unknown author";
  return (
    <Link
      href={`/book/${encodeURIComponent(item.book.id)}`}
      aria-label={`Open ${item.book.title}, by ${author}`}
      className="mini-pick lift-card rise flex w-full items-center gap-3.5 rounded-[14px] border border-border bg-surface p-3 text-left"
      style={{ "--i": i } as CSSProperties}
    >
      <span className="relative w-16 shrink-0">
        <span className="fglow" aria-hidden="true" style={{ background: `radial-gradient(closest-side, ${colour}, ${colour} 38%, transparent)` }} />
        <Cover book={item.book} size="sm" className="relative" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="line-clamp-2 font-display text-base leading-[1.2] font-semibold text-foreground">{item.book.title}</span>
        <span className="truncate text-xs text-body">{author}</span>
        <RatingLine rating={item.rating} count={false} />
        <span className="text-xs text-violet">{item.reason}</span>
      </span>
    </Link>
  );
}

/**
 * The endless "For you" feed on the home page. It loads more as the end comes near (and with the
 * "Load more" button), never runs out, and learns from the thumbs: up brings more like the book,
 * and three of them right away; down hides it, with Undo.
 */
export function ForYouFeed({ genres, liked: initialLiked, hidden: initialHidden }: { genres: string[]; liked: string[]; hidden: number }) {
  const toast = useToast();
  const [choice, setChoice] = useState(FOR_YOU);
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [votes, setVotes] = useState<Record<string, Vote | null>>({});
  const [leaving, setLeaving] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [liked, setLiked] = useState(initialLiked);
  const [hiddenTotal, setHiddenTotal] = useState(initialHidden);
  const cursor = useRef<string | null>(null);
  const token = useRef(0);
  const round = useRef(1);
  const seq = useRef(0);
  const busy = useRef(false);
  const chain = useRef({ y: -1, n: 0 });
  const grid = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const append = useCallback((page: FeedPage, chosen: string, replace: boolean) => {
    const add: Row[] = [];
    if (page.divider) {
      if (page.divider === "Worth a second look") round.current += 1;
      add.push(dividerRow(page.divider, `d${++seq.current}`, chosen, round.current));
    }
    page.items.forEach((item, i) => add.push({ kind: "card", key: `c${++seq.current}`, item, i }));
    setRows((before) => (replace ? add : [...before, ...add]));
    setVotes((before) => ({ ...Object.fromEntries(page.items.map((item) => [item.book.id, item.vote])), ...before }));
    cursor.current = page.nextCursor;
  }, []);

  const start = useCallback(
    (chosen: string) => {
      const mine = ++token.current;
      cursor.current = null;
      round.current = 1;
      busy.current = true;
      setStatus("loading");
      setRows([]);
      getPage(chosen, null)
        .then((page) => {
          if (mine !== token.current) return;
          append(page, chosen, true);
          setStatus("ready");
        })
        .catch(() => mine === token.current && setStatus("error"))
        .finally(() => {
          if (mine === token.current) busy.current = false;
        });
    },
    [append],
  );

  const loadMore = useCallback(() => {
    if (busy.current || !cursor.current) return;
    const mine = token.current;
    busy.current = true;
    setLoadingMore(true);
    getPage(choice, cursor.current)
      .then((page) => mine === token.current && append(page, choice, false))
      .catch(() => mine === token.current && toast("More picks could not load. Try Load more again."))
      .finally(() => {
        if (mine !== token.current) return;
        busy.current = false;
        setLoadingMore(false);
      });
  }, [append, choice, toast]);

  useEffect(() => {
    const first = setTimeout(() => start(FOR_YOU), 0);
    return () => clearTimeout(first);
  }, [start]);

  // Load more when the end of the feed comes within about 800 px. If a batch leaves the end still
  // in view, it carries on twice at most, then waits for a scroll or the button.
  const near = useCallback(() => {
    const y = window.scrollY;
    if (Math.abs(y - chain.current.y) < 4) {
      if (chain.current.n >= 2) return;
      chain.current.n += 1;
    } else {
      chain.current = { y, n: 0 };
    }
    loadMore();
  }, [loadMore]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || status !== "ready") return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && near(), { rootMargin: "800px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [near, status, rows.length, loadingMore]);

  const pick = (genre: string) => {
    if (genre === choice) return;
    setChoice(genre);
    start(genre);
    const heading = document.getElementById("for-you");
    if (heading && heading.getBoundingClientRect().top < 0) {
      heading.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  };

  const refreshTaste = () =>
    fetch("/api/v1/feed/genres")
      .then((response) => (response.ok ? (response.json() as Promise<{ liked: string[]; hidden: number }>) : undefined))
      .then((data) => {
        if (!data) return;
        setLiked(data.liked);
        setHiddenTotal(data.hidden);
      })
      .catch(() => undefined);

  /** Where the "Because you liked" strip goes: after the last card of the liked card's row. */
  const stripAt = (list: Row[], bookId: string): number => {
    const at = list.findIndex((row) => row.kind === "card" && row.item.book.id === bookId);
    if (at < 0) return list.length;
    const columns = grid.current ? getComputedStyle(grid.current).gridTemplateColumns.split(" ").filter(Boolean).length || 1 : 4;
    const shown = (row: Row) => row.kind !== "card" || !hidden.includes(row.item.book.id);
    let from = at;
    while (from > 0 && !(list[from - 1].kind !== "card" && shown(list[from - 1]))) from--;
    let place = 0;
    for (let j = from; j < at; j++) if (list[j].kind === "card" && shown(list[j])) place++;
    const rowEnd = (Math.floor(place / columns) + 1) * columns - 1;
    let pos = at + 1;
    let order = place;
    while (pos < list.length) {
      const row = list[pos];
      if (row.kind !== "card") break;
      if (!shown(row)) {
        pos++;
        continue;
      }
      if (order >= rowEnd) break;
      order++;
      pos++;
    }
    return pos;
  };

  const like = (item: FeedItem) => {
    const { id, title } = item.book;
    if (leaving.includes(id)) return;
    if (votes[id] === "up") {
      setVotes((v) => ({ ...v, [id]: null }));
      setRows((list) => list.filter((row) => !(row.kind === "strip" && row.forId === id)));
      toast(`Like removed: ${title}`);
      void sendVote(id, null).then(refreshTaste, () => undefined);
      return;
    }
    setVotes((v) => ({ ...v, [id]: "up" }));
    toast(`More like ${title} coming up`);
    sendVote(id, "up", { cursor: cursor.current, picks: true })
      .then((answer) => {
        void refreshTaste();
        const picks = answer.picks ?? [];
        if (picks.length === 0) return;
        setRows((list) => {
          if (list.some((row) => row.kind === "strip" && row.forId === id)) return list;
          const copy = [...list];
          copy.splice(stripAt(copy, id), 0, { kind: "strip", key: `s${++seq.current}`, forId: id, title, picks });
          return copy;
        });
      })
      .catch(() => {
        setVotes((v) => ({ ...v, [id]: null }));
        toast(`Could not save the like for ${title}`);
      });
  };

  const dislike = (item: FeedItem) => {
    const { id, title } = item.book;
    if (leaving.includes(id) || hidden.includes(id)) return;
    const was = votes[id] ?? null;
    const strips = rows.filter((row) => row.kind === "strip" && row.forId === id);
    setVotes((v) => ({ ...v, [id]: "down" }));
    setLeaving((list) => [...list, id]);
    setTimeout(() => {
      setLeaving((list) => list.filter((x) => x !== id));
      setHidden((list) => [...list, id]);
      if (strips.length) setRows((list) => list.filter((row) => !(row.kind === "strip" && row.forId === id)));
    }, 300);
    void sendVote(id, "down").then(refreshTaste, () => undefined);
    toast(`Hidden: ${title}. Less like it from now on`, {
      label: "Undo",
      run: () => {
        setHidden((list) => list.filter((x) => x !== id));
        setLeaving((list) => list.filter((x) => x !== id));
        setVotes((v) => ({ ...v, [id]: was }));
        if (strips.length) {
          setRows((list) => {
            const copy = [...list];
            const at = copy.findIndex((row) => row.kind === "card" && row.item.book.id === id);
            copy.splice(at + 1, 0, ...strips);
            return copy;
          });
        }
        void sendVote(id, was).then(refreshTaste, () => undefined);
        toast(`Restored ${title}`);
      },
    });
  };

  const rounds = 1 + rows.filter((row) => row.kind === "divider" && row.title === "Worth a second look").length;
  const cards = rows.filter((row) => row.kind === "card" && !hidden.includes(row.item.book.id)).length;
  const chip = (on: boolean) =>
    `min-h-10 shrink-0 rounded-full border px-4 text-[13px] font-bold transition hover:brightness-125 active:scale-[0.97] ${
      on ? "border-accent bg-accent text-accent-contrast" : "border-white/12 bg-surface text-body"
    }`;

  return (
    <section aria-labelledby="for-you" className="px-4 pt-9 pb-6 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-x-7 gap-y-3.5">
        <div>
          <p className="eyebrow mb-1.5">Picked from your shelves and your thumbs</p>
          <h2 id="for-you" className="scroll-mt-4 font-display text-[30px] font-semibold tracking-[-0.02em] lg:text-[40px]">For you</h2>
        </div>
        {liked.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-extrabold tracking-[0.14em] text-muted uppercase">Tuned to your taste</span>
            {liked.map((genre) => (
              <span key={genre} className="rise inline-flex items-center gap-1.5 rounded-full bg-violet-soft px-3 py-[5px] text-[13px] font-bold text-violet">
                <Glyph name="thumbUp" size={13} />
                {genre}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <div role="group" aria-label="Feed genre" className="thin-scroll -mx-4 mt-[18px] flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        <button type="button" aria-pressed={choice === FOR_YOU} onClick={() => pick(FOR_YOU)} className={chip(choice === FOR_YOU)}>
          For you
        </button>
        {genres.map((genre) => (
          <button key={genre} type="button" aria-pressed={choice === genre} onClick={() => pick(genre)} className={chip(choice === genre)}>
            {genre}
          </button>
        ))}
      </div>
      <p className="mt-3.5 text-sm text-body">
        {choice === FOR_YOU
          ? "Ranked from your shelves and every thumbs up or down. Keep scrolling: it never runs out."
          : `${choice} first, best matches on top. When it runs out, the feed carries on beyond it.`}
      </p>

      {status === "error" ? (
        <div role="alert" className="mt-5 flex flex-wrap items-center gap-4 rounded-[20px] border border-danger-line bg-surface px-5 py-4">
          <span className="text-[15px] font-semibold text-danger">The feed could not load.</span>
          <button type="button" onClick={() => start(choice)} className="min-h-11 rounded-full bg-accent px-[18px] text-sm font-extrabold text-accent-contrast transition hover:brightness-110 active:scale-[0.97]">
            Try again
          </button>
        </div>
      ) : null}

      <div
        ref={grid}
        aria-busy={status === "loading" || loadingMore}
        className="mt-[22px] grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] sm:gap-6"
      >
        {rows.map((row) => {
          if (row.kind === "divider") {
            return (
              <div key={row.key} className="rise col-span-full flex items-center gap-5 pt-5 pb-0.5">
                <span aria-hidden="true" className="h-px flex-[1_1_40px] bg-white/12" />
                <div className="text-center">
                  <p className="text-[11px] font-extrabold tracking-[0.14em] text-accent uppercase">{row.eyebrow}</p>
                  <h3 className="mt-1.5 font-display text-[28px] font-semibold tracking-[-0.02em]">{row.title}</h3>
                  <p className="mt-1.5 text-sm text-body">{row.sub}</p>
                </div>
                <span aria-hidden="true" className="h-px flex-[1_1_40px] bg-white/12" />
              </div>
            );
          }
          if (row.kind === "strip") {
            return (
              <section key={row.key} aria-label={`Because you liked ${row.title}`} className="rise col-span-full rounded-[20px] border border-[rgba(169,155,255,0.3)] bg-[rgba(169,155,255,0.08)] px-5 pt-[18px] pb-5">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent-soft text-accent">
                    <Glyph name="thumbUp" size={18} fill="var(--accent)" />
                  </span>
                  <h3 className="font-display text-lg font-semibold tracking-[-0.02em] sm:text-[22px]">Because you liked {row.title}</h3>
                  <span className="text-[13px] text-body">
                    {row.picks.length} {row.picks.length === 1 ? "pick" : "picks"} that share its author or genres
                  </span>
                </div>
                <div className="mt-3.5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3.5">
                  {row.picks.map((item, i) => (
                    <StripPick key={item.book.id} item={item} i={i} />
                  ))}
                </div>
              </section>
            );
          }
          if (hidden.includes(row.item.book.id)) return null;
          return (
            <FeedCard
              key={row.key}
              row={row}
              vote={votes[row.item.book.id] ?? null}
              leaving={leaving.includes(row.item.book.id)}
              onLike={() => like(row.item)}
              onDislike={() => dislike(row.item)}
            />
          );
        })}
        {status === "loading" || loadingMore ? Array.from({ length: status === "loading" ? 8 : 4 }, (_, i) => <Skeleton key={`sk${i}`} />) : null}
      </div>

      <div ref={sentinel} className="flex flex-col items-center gap-2.5 pt-9 pb-2">
        {status === "ready" ? (
          <button
            type="button"
            onClick={loadMore}
            aria-busy={loadingMore}
            className="inline-flex min-h-12 items-center gap-2.5 rounded-full border border-[rgba(245,181,68,0.4)] bg-accent-soft px-6 text-[15px] font-extrabold text-accent transition hover:brightness-125 active:scale-[0.97]"
          >
            <Glyph name="down" size={18} style={{ animation: loadingMore ? "floaty .9s ease-in-out infinite" : undefined }} />
            {loadingMore ? "Finding more picks…" : "Load more picks"}
          </button>
        ) : null}
        <p className="text-[13px] text-muted">
          {status === "loading"
            ? "Finding books for you on Open Library…"
            : status === "ready"
              ? `${cards} ${cards === 1 ? "pick" : "picks"} so far${rounds > 1 ? ` · round ${rounds}` : ""} · it keeps going`
              : ""}
        </p>
        {hiddenTotal > 0 ? (
          <p className="text-[13px] text-muted">
            {hiddenTotal === 1 ? "1 book is" : `${hiddenTotal} books are`} hidden by thumbs down.{" "}
            <button
              type="button"
              className="font-bold text-accent underline-offset-4 hover:underline"
              onClick={() =>
                fetch("/api/v1/suggestions/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clearHidden: true }) })
                  .then(() => {
                    setHidden([]);
                    toast("Hidden books can come back into the feed");
                    return refreshTaste();
                  })
                  .catch(() => toast("That did not work. Try again."))
              }
            >
              Show them again
            </button>
          </p>
        ) : null}
      </div>
    </section>
  );
}
