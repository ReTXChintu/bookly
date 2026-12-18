"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

type Direction = "rtl" | "ltr";
type Size = [number | null, number | null];

type Props = {
  bookId: string;
  title: string;
  author: string;
  /** Width and height of each page, null where the picture's size is not known. */
  sizes: Size[];
  direction: Direction;
  /** The page to open at, from 1. */
  start: number;
  /** Changes when the volume is replaced: part of every page's address, so cached pages stay right. */
  version: number;
};

// The reading page's colours, the player's light and dark pages.
const THEMES = {
  light: { bg: "#f7f4ee", panel: "#efebe3", panel2: "#e4ded1", line: "#d6cfc0", ink: "#1f1b16", strong: "#120d08", muted: "#665e52", accent: "#9a4a1c", onAccent: "#fff8f1" },
  dark: { bg: "#05060b", panel: "#121422", panel2: "#1a1d30", line: "rgba(255,255,255,0.08)", ink: "#e9e4da", strong: "#f4efe6", muted: "#b7b4c9", accent: "#f5b544", onAccent: "#1b1203" },
} as const;
type ThemeId = keyof typeof THEMES;

const PREFS_KEY = "bookly-manga";
/** Two pages side by side on a screen at least this wide that is wider than tall. */
const SPREAD_QUERY = "(min-width: 1024px) and (min-aspect-ratio: 1/1)";
const MAX_ZOOM = 4;
const SAVE_AFTER_MS = 800;

function loadTheme(): ThemeId {
  try {
    const saved = (JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as { theme?: string }).theme;
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Private browsing or a damaged value: follow the system.
  }
  return "dark"; // the night of the app; Light is one tap away
}

/**
 * The pages shown together, in reading order. One at a time, or on a wide screen in pairs: the first
 * page (the cover) alone, then two by two, except that a page wider than tall (a picture drawn across
 * both pages) stands alone, and so does a page left without a partner before it.
 */
function buildViews(sizes: Size[], spread: boolean): number[][] {
  if (!spread) return sizes.map((_, i) => [i]);
  const wide = (i: number) => {
    const [w, h] = sizes[i];
    return w !== null && h !== null && w > h;
  };
  const views: number[][] = sizes.length ? [[0]] : [];
  let i = 1;
  while (i < sizes.length) {
    if (!wide(i) && i + 1 < sizes.length && !wide(i + 1)) {
      views.push([i, i + 1]);
      i += 2;
    } else {
      views.push([i]);
      i += 1;
    }
  }
  return views;
}

function Icon({ path, size = 22 }: { path: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {path}
    </svg>
  );
}

const ICONS = {
  chevron: <path d="M15 5l-7 7 7 7" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  settings: <path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
};

type View = { scale: number; x: number; y: number };
const FIT: View = { scale: 1, x: 0, y: 0 };

export default function MangaReader({ bookId, title, author, sizes, direction: initialDirection, start, version }: Props) {
  const count = sizes.length;
  const [at, setAt] = useState(() => Math.min(count - 1, Math.max(0, start - 1)));
  const [direction, setDirection] = useState<Direction>(initialDirection);
  const [spread, setSpread] = useState(() => window.matchMedia(SPREAD_QUERY).matches);
  const [theme, setTheme] = useState<ThemeId>(loadTheme);
  const [zoom, setZoom] = useState<View>(FIT);
  const [sheet, setSheet] = useState(false);
  const [failed, setFailed] = useState<Set<number>>(() => new Set());
  // A finger or the mouse is down on the page: the zoomed page follows it without easing.
  const [dragging, setDragging] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const rtl = direction === "rtl";

  const views = useMemo(() => buildViews(sizes, spread), [sizes, spread]);
  const viewIndex = Math.max(0, views.findIndex((pages) => pages.includes(at)));
  const shown = views[viewIndex] ?? [0];
  // The last page on screen counts as read.
  const reached = shown[shown.length - 1] + 1;
  const src = useCallback((page: number) => `/api/manga/${bookId}/${page + 1}?v=${version}`, [bookId, version]);

  useEffect(() => {
    const query = window.matchMedia(SPREAD_QUERY);
    const onChange = () => setSpread(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  // --- turning pages -----------------------------------------------------------------

  const goToView = useCallback(
    (index: number) => {
      const target = views[Math.min(views.length - 1, Math.max(0, index))];
      if (!target) return;
      setAt(target[0]);
      setZoom(FIT);
    },
    [views],
  );
  const next = useCallback(() => goToView(viewIndex + 1), [goToView, viewIndex]);
  const previous = useCallback(() => goToView(viewIndex - 1), [goToView, viewIndex]);
  /** The page on the left or right of the screen, which depends on the reading direction. */
  const turnLeft = useCallback(() => (rtl ? next() : previous()), [rtl, next, previous]);
  const turnRight = useCallback(() => (rtl ? previous() : next()), [rtl, next, previous]);

  // The next few pages load before they are needed, and the one before for going back.
  useEffect(() => {
    const ahead = [...(views[viewIndex + 1] ?? []), ...(views[viewIndex + 2] ?? []), ...(views[viewIndex + 3] ?? []), ...(views[viewIndex - 1] ?? [])];
    const images = ahead.map((page) => {
      const image = new Image();
      image.decoding = "async";
      image.src = src(page);
      return image;
    });
    return () => images.forEach((image) => (image.src = ""));
  }, [views, viewIndex, src]);

  // --- saving the place ---------------------------------------------------------------

  const latest = useRef({ page: reached, direction });
  const saved = useRef({ page: start, direction: initialDirection });
  const save = useCallback(() => {
    const { page, direction: dir } = latest.current;
    if (saved.current.page === page && saved.current.direction === dir) return;
    saved.current = { page, direction: dir };
    // keepalive lets the request finish even while the page is closing.
    void fetch(`/api/v1/books/${bookId}/manga`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page, direction: dir }),
      keepalive: true,
    }).catch(() => undefined);
  }, [bookId]);

  useEffect(() => {
    latest.current = { page: reached, direction };
    const timer = setTimeout(save, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [reached, direction, save]);
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [save]);

  const chooseTheme = useCallback((id: ThemeId) => {
    setTheme(id);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ theme: id }));
    } catch {
      // Private browsing: the choice lasts for this visit only.
    }
  }, []);

  // --- zoom and pan ---------------------------------------------------------------------

  /** Keeps the zoomed page from being pushed off the screen. */
  const settle = useCallback((view: View): View => {
    const box = stage.current?.getBoundingClientRect();
    const scale = Math.min(MAX_ZOOM, Math.max(1, view.scale));
    if (!box || scale === 1) return FIT;
    const limitX = ((scale - 1) * box.width) / 2;
    const limitY = ((scale - 1) * box.height) / 2;
    return { scale, x: Math.min(limitX, Math.max(-limitX, view.x)), y: Math.min(limitY, Math.max(-limitY, view.y)) };
  }, []);

  /** Zooms by `factor`, keeping the point under (clientX, clientY) where it is; the centre without one. */
  const zoomBy = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const box = stage.current?.getBoundingClientRect();
      if (!box) return;
      setZoom((before) => {
        const scale = Math.min(MAX_ZOOM, Math.max(1, before.scale * factor));
        const qx = clientX === undefined ? 0 : clientX - (box.left + box.width / 2);
        const qy = clientY === undefined ? 0 : clientY - (box.top + box.height / 2);
        return settle({ scale, x: qx - (scale * (qx - before.x)) / before.scale, y: qy - (scale * (qy - before.y)) / before.scale });
      });
    },
    [settle],
  );

  // Pointers on the page: a tap turns (left or right half), a swipe turns, a drag pans when zoomed, two fingers pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ x: number; y: number; moved: boolean; view: View; pinch?: { distance: number; mx: number; my: number } } | null>(null);

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    setDragging(true);
    if (points.length === 1) {
      gesture.current = { x: event.clientX, y: event.clientY, moved: false, view: zoom };
    } else if (points.length === 2 && gesture.current) {
      const [a, b] = points;
      gesture.current = {
        ...gesture.current,
        moved: true,
        view: zoom,
        pinch: { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 },
      };
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    const points = [...pointers.current.values()];
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    if (g.pinch && points.length >= 2) {
      const [a, b] = points;
      const scale = Math.min(MAX_ZOOM, Math.max(1, (g.view.scale * Math.hypot(a.x - b.x, a.y - b.y)) / g.pinch.distance));
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      // The point that was under the fingers' middle stays under it, wherever the fingers move.
      setZoom(
        settle({
          scale,
          x: mx - cx - (scale * (g.pinch.mx - cx - g.view.x)) / g.view.scale,
          y: my - cy - (scale * (g.pinch.my - cy - g.view.y)) / g.view.scale,
        }),
      );
      return;
    }
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    if (Math.hypot(dx, dy) > 8) g.moved = true;
    if (g.view.scale > 1 && g.moved) setZoom(settle({ ...g.view, x: g.view.x + dx, y: g.view.y + dy }));
  };

  const onPointerUp = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    const g = gesture.current;
    if (!g || pointers.current.size > 0) return;
    gesture.current = null;
    setDragging(false);
    if (g.pinch || g.view.scale > 1) return; // pinching or panning, not turning
    const dx = event.clientX - g.x;
    const dy = event.clientY - g.y;
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    if (!g.moved) {
      // A tap or click: the left half turns towards the left, the right half towards the right.
      if (event.clientX < box.left + box.width / 2) turnLeft();
      else turnRight();
    } else if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      // A swipe drags the page aside, as with paper: a swipe to the right shows what is on the left.
      if (dx > 0) turnLeft();
      else turnRight();
    }
  };

  const onPointerCancel = (event: React.PointerEvent) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size > 0) return;
    gesture.current = null;
    setDragging(false);
  };

  // Ctrl + wheel (and a trackpad pinch, which arrives as one) zooms at the pointer; the wheel pans a zoomed page.
  useEffect(() => {
    const box = stage.current;
    if (!box) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        zoomBy(Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY);
      } else {
        setZoom((before) => {
          if (before.scale === 1) return before;
          event.preventDefault();
          return settle({ ...before, x: before.x - event.deltaX, y: before.y - event.deltaY });
        });
      }
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, [zoomBy, settle]);

  // Arrows turn the way they point; Space and Page Down go on; + and − zoom; 0 or Escape fits the page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName))) return;
      const keys: Record<string, () => void> = {
        ArrowLeft: turnLeft,
        ArrowRight: turnRight,
        PageDown: next,
        PageUp: previous,
        " ": event.shiftKey ? previous : next,
        Home: () => goToView(0),
        End: () => goToView(views.length - 1),
        "+": () => zoomBy(1.25),
        "=": () => zoomBy(1.25),
        "-": () => zoomBy(0.8),
        "0": () => setZoom(FIT),
        Escape: () => (sheet ? setSheet(false) : setZoom(FIT)),
      };
      const action = keys[event.key];
      if (!action) return;
      // Space on a focused button would press it as well.
      if (event.key === " " && target?.tagName === "BUTTON") return;
      event.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [turnLeft, turnRight, next, previous, goToView, views.length, zoomBy, sheet]);

  // --- the screen -------------------------------------------------------------------------

  const colours = THEMES[theme];
  const vars = {
    "--r-bg": colours.bg,
    "--r-panel": colours.panel,
    "--r-panel-2": colours.panel2,
    "--r-line": colours.line,
    "--r-ink": colours.ink,
    "--r-strong": colours.strong,
    "--r-muted": colours.muted,
    "--r-accent": colours.accent,
    "--r-on-accent": colours.onAccent,
    colorScheme: theme,
  } as CSSProperties;

  const first = shown[0] + 1;
  const pageLabel = shown.length === 2 ? `Pages ${first}–${first + 1} of ${count}` : `Page ${first} of ${count}`;
  const percent = Math.round((reached / count) * 100);
  const iconButton = "grid shrink-0 cursor-pointer place-items-center rounded-full text-[var(--r-ink)] transition hover:bg-[var(--r-panel-2)] disabled:cursor-default disabled:opacity-40";
  const segment = (on: boolean) =>
    `h-10 cursor-pointer rounded-[10px] px-3.5 text-sm font-semibold whitespace-nowrap transition ${on ? "bg-[var(--r-accent)] text-[var(--r-on-accent)]" : "text-[var(--r-ink)]"}`;
  const atStart = viewIndex === 0;
  const atEnd = viewIndex >= views.length - 1;

  const directionChoice = (
    <div role="group" aria-label="Reading direction" className="grid grid-cols-2 gap-0.5 rounded-xl bg-[var(--r-panel-2)] p-0.5">
      <button type="button" className={segment(rtl)} aria-pressed={rtl} onClick={() => setDirection("rtl")}>Right to left</button>
      <button type="button" className={segment(!rtl)} aria-pressed={!rtl} onClick={() => setDirection("ltr")}>Left to right</button>
    </div>
  );
  const themeChoice = (
    <div role="group" aria-label="Page colour" className="grid grid-cols-2 gap-0.5 rounded-xl bg-[var(--r-panel-2)] p-0.5">
      <button type="button" className={segment(theme === "light")} aria-pressed={theme === "light"} onClick={() => chooseTheme("light")}>Light</button>
      <button type="button" className={segment(theme === "dark")} aria-pressed={theme === "dark"} onClick={() => chooseTheme("dark")}>Dark</button>
    </div>
  );

  const zoomControls = (
    <div className="flex items-center gap-1">
      <button type="button" className={`${iconButton} h-11 w-11`} aria-label="Zoom out" disabled={zoom.scale <= 1} onClick={() => zoomBy(0.8)}><Icon path={ICONS.minus} size={20} /></button>
      <button
        type="button"
        onClick={() => setZoom(FIT)}
        disabled={zoom.scale === 1}
        aria-label="Fit the page to the screen"
        className="h-11 min-w-[56px] cursor-pointer rounded-xl px-2 text-sm font-semibold text-[var(--r-ink)] tabular-nums transition hover:bg-[var(--r-panel-2)] disabled:cursor-default"
      >
        {Math.round(zoom.scale * 100)}%
      </button>
      <button type="button" className={`${iconButton} h-11 w-11`} aria-label="Zoom in" disabled={zoom.scale >= MAX_ZOOM} onClick={() => zoomBy(1.25)}><Icon path={ICONS.plus} size={20} /></button>
    </div>
  );

  const slider = (
    <input
      type="range"
      min={1}
      max={count}
      step={1}
      value={first}
      dir={rtl ? "rtl" : "ltr"}
      onChange={(e) => {
        const page = Number(e.target.value) - 1;
        setAt(page);
        setZoom(FIT);
      }}
      aria-label="Page"
      aria-valuetext={pageLabel}
      className="seek min-w-0 flex-1"
      style={{ "--seek": `${count > 1 ? ((first - 1) / (count - 1)) * 100 : 100}%` } as CSSProperties}
    />
  );

  // The page turners sit on the side the page turns to: in a manga "next" is on the left.
  const leftButton = (
    <button type="button" className={`${iconButton} h-11 w-11`} onClick={turnLeft} disabled={rtl ? atEnd : atStart} aria-label={rtl ? "Next page" : "Previous page"}>
      <Icon path={ICONS.left} />
    </button>
  );
  const rightButton = (
    <button type="button" className={`${iconButton} h-11 w-11`} onClick={turnRight} disabled={rtl ? atStart : atEnd} aria-label={rtl ? "Previous page" : "Next page"}>
      <Icon path={ICONS.right} />
    </button>
  );

  const picture = (page: number, side: "left" | "right" | "alone") => (
    <div
      key={page}
      style={{ animation: "page-in .45s cubic-bezier(.2,.8,.2,1) backwards" }}
      className={`flex h-full min-w-0 items-center ${side === "alone" ? "w-full justify-center" : `w-1/2 ${side === "left" ? "justify-end" : "justify-start"}`}`}
    >
      {failed.has(page) ? (
        <p className="px-6 text-center text-sm text-[var(--r-muted)]">Page {page + 1} could not be loaded.</p>
      ) : (
        // Pages come from the archive at their own size; the image optimiser would only add a copy.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src(page)}
          alt={`Page ${page + 1}`}
          draggable={false}
          onError={() => setFailed((before) => new Set(before).add(page))}
          className="block max-h-full max-w-full object-contain select-none"
          style={{ aspectRatio: sizes[page][0] && sizes[page][1] ? `${sizes[page][0]} / ${sizes[page][1]}` : undefined }}
        />
      )}
    </div>
  );

  // In a manga the first of two pages is on the right.
  const onScreen =
    shown.length === 2
      ? rtl
        ? [picture(shown[1], "left"), picture(shown[0], "right")]
        : [picture(shown[0], "left"), picture(shown[1], "right")]
      : [picture(shown[0], "alone")];

  return (
    <div style={vars} className="fixed inset-0 z-20 flex flex-col overflow-hidden bg-[var(--r-bg)] text-[var(--r-ink)] transition-colors duration-300">
      {/* Top bar */}
      <header className="flex items-center gap-3 border-b border-[var(--r-line)] bg-[var(--r-panel)] px-4 py-2 lg:px-8">
        <Link href={`/book/${bookId}`} className="flex min-h-11 min-w-0 items-center gap-2" aria-label={`Back to ${title}`}>
          <Icon path={ICONS.chevron} />
          <span className="truncate font-display text-[22px] font-semibold text-[var(--r-strong)]">{title}</span>
        </Link>
        {author ? <span className="hidden shrink-0 text-sm text-[var(--r-muted)] xl:block">{author}</span> : null}
        <span className="flex-1" />
        <div className="hidden items-center gap-3 lg:flex">
          {directionChoice}
          {themeChoice}
        </div>
        <button type="button" className={`${iconButton} h-11 w-11 lg:hidden`} aria-label="Reader settings" onClick={() => setSheet(true)}>
          <Icon path={ICONS.settings} />
        </button>
      </header>

      {/* The page or pages */}
      <div
        ref={stage}
        role="region"
        aria-label={`${pageLabel}. Tap the left or right half to turn.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        className={`relative min-h-0 flex-1 touch-none overflow-hidden select-none ${zoom.scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}`}
      >
        <div
          className="flex h-full w-full items-stretch justify-center px-2 py-3 lg:px-6 lg:py-4"
          style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`, transition: dragging ? undefined : "transform 120ms ease-out" }}
        >
          {onScreen}
        </div>
      </div>

      {/* Wide: the page, the turners with the slider, the zoom. */}
      <footer className="hidden grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] items-center gap-6 border-t border-[var(--r-line)] bg-[var(--r-panel)] px-8 py-2.5 lg:grid">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="truncate text-[15px] font-semibold text-[var(--r-strong)] tabular-nums">{pageLabel}</p>
          <p className="text-[13px] text-[var(--r-muted)]">
            {rtl ? "Right to left" : "Left to right"} · {percent}% read
          </p>
        </div>
        <div className="flex items-center gap-3">
          {leftButton}
          {slider}
          {rightButton}
        </div>
        <div className="flex justify-end">{zoomControls}</div>
      </footer>

      {/* Narrow */}
      <footer className="flex flex-col gap-1 border-t border-[var(--r-line)] bg-[var(--r-panel)] px-4 pt-2 pb-3 lg:hidden">
        <div className="flex">{slider}</div>
        <div className="flex items-center justify-between gap-2">
          {leftButton}
          <p className="min-w-0 truncate text-center text-sm font-semibold tabular-nums">
            {pageLabel}
            <span className="font-normal text-[var(--r-muted)]"> · {percent}%</span>
          </p>
          {rightButton}
        </div>
      </footer>

      {sheet ? (
        <div className="fixed inset-0 z-30 flex flex-col justify-end bg-[rgba(10,8,6,0.55)] lg:hidden" onClick={() => setSheet(false)}>
          <div
            role="dialog"
            aria-label="Reader settings"
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col gap-[18px] rounded-t-[22px] bg-[var(--r-panel)] px-5 pt-2.5 pb-6 shadow-[0_-12px_40px_rgba(0,0,0,.35)]"
          >
            <div aria-hidden="true" className="h-1 w-10 shrink-0 self-center rounded-full bg-[var(--r-line)]" />
            <div className="flex items-center justify-between">
              <h2 className="font-reading text-[22px] font-medium text-[var(--r-strong)]">Reading</h2>
              <button type="button" className={`${iconButton} h-11 w-11 bg-[var(--r-panel-2)]`} aria-label="Close" onClick={() => setSheet(false)}>
                <Icon path={ICONS.close} size={20} />
              </button>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-semibold text-[var(--r-muted)]">Direction</p>
              {directionChoice}
              <p className="text-[13px] text-[var(--r-muted)]">Manga reads right to left; most comics left to right.</p>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-semibold text-[var(--r-muted)]">Page</p>
              {themeChoice}
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-semibold text-[var(--r-muted)]">Zoom</p>
              <div className="flex">{zoomControls}</div>
              <p className="text-[13px] text-[var(--r-muted)]">Or pinch the page. Drag to look around a zoomed page.</p>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
