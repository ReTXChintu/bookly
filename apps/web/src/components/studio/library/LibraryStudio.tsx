"use client";

import { useCallback, useEffect, useState } from "react";
import type { LibraryItem } from "@/lib/studio-shared";
import { getJson } from "../api";
import { SCover } from "../Cover";
import { SIcon } from "../Icons";
import { useStudioStatus } from "../StudioShell";
import { FlashToast } from "../Toaster";
import { BookDrawer } from "./BookDrawer";

const TONE = { ok: "sx-b-ok", violet: "sx-b-violet", gold: "sx-b-gold", none: "sx-b-none", danger: "sx-b-danger" } as const;

type Filter = "all" | "narrated" | "queue" | "needs" | "manga";
const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["narrated", "Narrated"],
  ["queue", "In the queue"],
  ["needs", "Needs a text"],
  ["manga", "Has manga"],
];
const TESTS: Record<Filter, (b: LibraryItem) => boolean> = {
  all: () => true,
  narrated: (b) => b.audio.state === "done",
  queue: (b) => b.audio.state === "running" || b.audio.state === "queued" || b.audio.state === "paused",
  needs: (b) => !b.hasEpub && !b.manga,
  manga: (b) => Boolean(b.manga),
};

function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** The Library tab: every book with its audio, text and manga at a glance; a book opens in a side panel. */
export function LibraryStudio({ initialItems, initialBook, message }: { initialItems: LibraryItem[]; initialBook?: string; message?: { text: string; kind: "ok" | "danger" } }) {
  const setStatus = useStudioStatus();
  const [items, setItems] = useState(initialItems);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(initialBook ?? null);

  const refresh = useCallback(async () => {
    try {
      const data = await getJson<{ items: LibraryItem[] }>("/admin/api/library");
      setItems(data.items);
      setStatus({ library: data.items.length });
    } catch {
      // Keeps the list it has.
    }
  }, [setStatus]);

  // The open book is kept in the address, so a reload or a shared link opens it again.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (open) url.searchParams.set("book", open);
    else url.searchParams.delete("book");
    url.searchParams.delete("audio");
    url.searchParams.delete("manga");
    window.history.replaceState(window.history.state, "", url);
  }, [open]);

  const q = words(query);
  const shown = items.filter(TESTS[filter]).filter((b) => {
    if (!q.length) return true;
    const w = words(`${b.book.title} ${b.book.author}`);
    return q.every((t) => w.some((x) => x.startsWith(t)));
  });
  const narrated = items.filter(TESTS.narrated).length;
  const queued = items.filter(TESTS.queue).length;
  const needs = items.filter(TESTS.needs).length;

  const close = () => {
    const id = open;
    setOpen(null);
    window.setTimeout(() => (id ? document.getElementById(`lib-${id}`)?.focus({ preventScroll: true }) : undefined), 40);
  };

  return (
    <>
      <FlashToast text={message?.text} kind={message?.kind} />
      <main className="sx-screen" style={{ padding: "30px var(--sx-pad, 32px) 120px", display: "flex", flexDirection: "column", gap: 20 }} aria-labelledby="lib-h">
        <div className="sx-lib-head sx-rise" style={{ ["--i" as string]: 0 }}>
          <div>
            <p className="sx-eyebrow">Library</p>
            <h1 id="lib-h" className="sx-disp sx-h1" style={{ marginTop: 8 }}>
              Your books
            </h1>
            <p className="sx-lede" style={{ marginTop: 6 }}>
              {items.length} books · {narrated} narrated · {queued} narrating or queued · {needs} still need a text
            </p>
          </div>
          <div className="sx-lib-search">
            <SIcon name="search" strokeWidth={2} />
            <label htmlFor="lib-q" className="sx-vh">
              Search your library
            </label>
            <input id="lib-q" className="sx-input" type="search" placeholder="Search your library" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <div className="sx-chips sx-rise" style={{ ["--i" as string]: 1 }} role="group" aria-label="Filter books">
          {FILTERS.map(([key, label]) => (
            <button key={key} type="button" className="sx-chip" aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} <span className="sx-cn">{items.filter(TESTS[key]).length}</span>
            </button>
          ))}
        </div>
        {shown.length ? (
          <div className="sx-lgrid">
            {shown.map((b, i) => (
              <button
                key={b.book.id}
                type="button"
                id={`lib-${b.book.id}`}
                className={`sx-lcard ${open === b.book.id ? "sx-sel" : ""}`}
                style={{ ["--i" as string]: Math.min(i, 16) }}
                aria-label={`Open ${b.book.title}`}
                onClick={() => setOpen(b.book.id)}
              >
                <SCover book={b.book} w={62} h={93} sm />
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="sx-lt">{b.book.title}</span>
                  <span className="sx-la">
                    {b.book.author}
                    {b.book.year ? ` · ${b.book.year}` : ""}
                  </span>
                  <span className="sx-badges">
                    <span className={`sx-pill ${TONE[b.audio.tone]}`}>{b.audio.label}</span>
                    {b.text ? <span className="sx-pill sx-b-violet">{b.text.label}</span> : !b.manga ? <span className="sx-pill sx-b-none">{b.freeKnown ? "Free edition found" : "Needs a text"}</span> : null}
                    {b.manga ? <span className="sx-pill sx-b-gold">Manga · {b.manga.direction === "rtl" ? "RTL" : "LTR"}</span> : null}
                  </span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="sx-empty" role="status">
            <SIcon name="book" strokeWidth={1.6} />
            <p className="sx-disp" style={{ fontSize: 22 }}>
              {!items.length ? "No books yet" : query.trim() ? `No book matches “${query.trim()}” here` : "No books in this filter yet"}
            </p>
            {items.length ? (
              <button
                type="button"
                className="sx-btn sx-btn-sm"
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
              >
                Show all books
              </button>
            ) : (
              <p className="sx-muted">Put books on your shelves in the reading app, or find one on the Narrate tab.</p>
            )}
          </div>
        )}
      </main>
      {open ? <BookDrawer key={open} bookId={open} onClose={close} onChanged={() => void refresh()} /> : null}
    </>
  );
}
