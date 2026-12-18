"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { fmtBytes, fmtDuration, fmtSec, num, voiceName, type BookDetail, type Candidate, type StartFacts, type TextOptions } from "@/lib/studio-shared";
import { getJson, postJson, reducedMotion, uploadWithProgress } from "../api";
import { Glow, SCover } from "../Cover";
import { Eq, SIcon } from "../Icons";
import { TextDrop, textKind, type DropStatus } from "../TextDrop";
import { useToast } from "../Toaster";
import { playInfo, usePlayer } from "../usePlayer";

const TONE = { ok: "sx-b-ok", violet: "sx-b-violet", gold: "sx-b-gold", none: "sx-b-none", danger: "sx-b-danger" } as const;
const LEVEL = { strong: "Strong", possible: "Possible", unlikely: "Unlikely" } as const;
const MANGA_RESULTS: Record<string, string> = {
  saved: "Manga pages uploaded",
  removed: "Manga pages removed",
  missing: "Choose a CBZ or EPUB file first.",
  "too-big": "That file is larger than 250 MB.",
  cbr: "That is a CBR (RAR) file, which can’t be opened here. Convert it to CBZ first.",
  cb7: "That is a CB7 (7-Zip) file, which can’t be opened here. Convert it to CBZ first.",
  pdf: "PDFs are not supported. Upload a CBZ, or an EPUB whose pages are pictures.",
  "not-archive": "That file is not a CBZ or an EPUB.",
  "no-pages": "No page pictures were found in that file.",
  "text-epub": "That EPUB is a text book, not pages of pictures. Use it as the book’s text instead.",
  drm: "That EPUB is copy-protected (DRM), so its pages can’t be read.",
  failed: "The upload could not be saved.",
};

type Preview = { loading: boolean; text?: string; where?: "start" | "early" | "middle"; reason?: string };

/**
 * One book in the Library, in a panel that slides in from the right: its audio (play, narrate
 * again, remove), its text (drop in an EPUB or PDF, use the free edition or another Internet
 * Archive copy) and its manga pages (CBZ upload with progress, reading direction).
 */
export function BookDrawer({ bookId, onClose, onChanged }: { bookId: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const player = usePlayer();
  const [detail, setDetail] = useState<BookDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<TextOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState<"audio" | "manga" | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [textFile, setTextFile] = useState<File | null>(null);
  const [textStatus, setTextStatus] = useState<DropStatus>(null);
  const [cbz, setCbz] = useState<File | null>(null);
  const [cbzPct, setCbzPct] = useState<number | null>(null);
  const [direction, setDirection] = useState<"rtl" | "ltr">("rtl");
  const [showUnlikely, setShowUnlikely] = useState(false);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  const [openPreview, setOpenPreview] = useState<Set<string>>(new Set());
  const panel = useRef<HTMLElement>(null);

  const loadDetail = async () => {
    try {
      const data = await getJson<BookDetail>(`/admin/api/book?id=${encodeURIComponent(bookId)}`);
      setDetail(data);
      if (data.item.manga) setDirection(data.item.manga.direction);
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : "This book could not be opened.");
      return undefined;
    }
  };
  const loadOptions = async (refresh = false) => {
    try {
      setOptions(await getJson<TextOptions>(`/admin/api/options?id=${encodeURIComponent(bookId)}${refresh ? "&refresh=1" : ""}`));
      setOptionsError(null);
    } catch (e) {
      setOptionsError(e instanceof Error ? e.message : "The lookup failed.");
    }
  };

  useEffect(() => {
    void (async () => {
      const data = await loadDetail();
      if (data && !(data.item.manga && !data.item.hasEpub)) void loadOptions();
    })();
    window.setTimeout(() => document.getElementById("drawer-close")?.focus({ preventScroll: true }), 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per book; the drawer is remounted for another
  }, [bookId]);

  const close = () => {
    if (leaving) return;
    player.stopAll();
    setLeaving(true);
    window.setTimeout(onClose, reducedMotion() ? 20 : 280);
  };

  const changed = async () => {
    await loadDetail();
    onChanged();
  };

  // Keep the keyboard inside the panel; Escape closes it.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== "Tab" || !panel.current) return;
    const focusable = [...panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled])")].filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const item = detail?.item;
  const book = item?.book;
  const audio = item?.audio;

  // --- actions -----------------------------------------------------------------------------
  const removeAudio = async () => {
    setWorking("audio");
    player.stopAll();
    try {
      await postJson("/admin/api/audio", { bookId, op: "remove" });
      toast(`Removed the audio for ${book?.title}. The text stays.`, { kind: "danger" });
      setAsking(null);
      await changed();
    } catch (e) {
      toast(e instanceof Error ? e.message : "That did not work.", { kind: "danger" });
    } finally {
      setWorking(null);
    }
  };

  // The book's text from the owner's computer: kept (not narrated) as soon as it is dropped in.
  const uploadText = async (file: File) => {
    const kind = textKind(file) ?? "EPUB";
    const form = new FormData();
    form.set("epub", file);
    form.set("narrate", "0");
    setTextFile(file);
    setTextStatus({ kind: "progress", pct: 0, text: `Uploading your ${kind}` });
    try {
      const facts = await uploadWithProgress<StartFacts>(`/api/books/${encodeURIComponent(bookId)}/epub?respond=json`, form, (f) =>
        setTextStatus(f >= 1 ? { kind: "working", text: kind === "PDF" ? "Reading the words in the PDF…" : "Checking the EPUB…" } : { kind: "progress", pct: Math.round(f * 100), text: `Uploading your ${kind}` }),
      );
      const words = facts.chars ? ` · about ${num(Math.max(1, Math.round(facts.chars / 5.8 / 1000)))}k words` : "";
      const chapters = facts.chapters && facts.chapters >= 2 ? ` · ${facts.chapters} chapters` : "";
      setTextStatus({ kind: "done", text: `Saved as the book’s text${chapters}${words}` });
      toast(`${item?.hasEpub ? "Text replaced" : "Text added"} for ${book?.title} · from your ${kind}`);
      await changed();
      void loadOptions();
    } catch (e) {
      setTextStatus(null);
      setTextFile(null);
      toast(e instanceof Error ? e.message : "The upload failed.", { kind: "danger" });
    }
  };

  const adoptText = async (source: { kind: "free" } | { kind: "archive"; itemId: string }, label: string) => {
    setWorking(source.kind === "free" ? "free" : `ia:${source.itemId}`);
    try {
      await postJson("/admin/api/text", { bookId, source });
      toast(`Text set to ${label}`);
      await changed();
      void loadOptions();
    } catch (e) {
      toast(e instanceof Error ? e.message : "That copy could not be fetched.", { kind: "danger" });
    } finally {
      setWorking(null);
    }
  };

  const setDir = async (dir: "rtl" | "ltr") => {
    if (dir === direction) return;
    setDirection(dir);
    if (!item?.manga) return;
    try {
      await postJson("/admin/api/manga", { bookId, direction: dir });
      toast(`${book?.title} now reads ${dir === "rtl" ? "right to left" : "left to right"}`, { kind: "info" });
      await changed();
    } catch (e) {
      toast(e instanceof Error ? e.message : "That did not work.", { kind: "danger" });
    }
  };

  const uploadCbz = async () => {
    if (!cbz || cbzPct !== null) return;
    const form = new FormData();
    form.set("volume", cbz);
    form.set("direction", direction);
    setCbzPct(0);
    try {
      const result = await uploadWithProgress<{ ok: boolean; result: string }>(`/api/books/${encodeURIComponent(bookId)}/manga?respond=json`, form, (f) => setCbzPct(Math.round(f * 100)));
      toast(`${MANGA_RESULTS[result.result] ?? "Uploaded"} · reads ${direction === "rtl" ? "right to left" : "left to right"}`);
      setCbz(null);
      await changed();
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      toast(MANGA_RESULTS[code] ?? (code || "The upload failed."), { kind: "danger" });
    } finally {
      setCbzPct(null);
    }
  };

  const removeManga = async () => {
    setWorking("manga");
    const form = new FormData();
    form.set("intent", "remove");
    try {
      await uploadWithProgress(`/api/books/${encodeURIComponent(bookId)}/manga?respond=json`, form, () => undefined);
      toast("Manga pages removed", { kind: "danger" });
      setAsking(null);
      await changed();
    } catch (e) {
      toast(e instanceof Error ? e.message : "That did not work.", { kind: "danger" });
    } finally {
      setWorking(null);
    }
  };

  const togglePreview = async (c: Candidate) => {
    const next = new Set(openPreview);
    if (next.has(c.id)) next.delete(c.id);
    else next.add(c.id);
    setOpenPreview(next);
    if (!next.has(c.id) || previews[c.id] || c.preview) return;
    setPreviews((p) => ({ ...p, [c.id]: { loading: true } }));
    try {
      const data = await getJson<{ text?: string; where: "start" | "early" | "middle"; reason?: string }>(`/admin/api/preview?item=${encodeURIComponent(c.id)}`);
      setPreviews((p) => ({ ...p, [c.id]: { loading: false, ...data } }));
    } catch (e) {
      setPreviews((p) => ({ ...p, [c.id]: { loading: false, reason: e instanceof Error ? e.message : "No preview." } }));
    }
  };

  // --- what to say ----------------------------------------------------------------------------
  const trackKey = detail?.firstTrack !== undefined ? `track:${bookId}:${detail.firstTrack}` : "";
  const info = playInfo(player, trackKey, 0);
  const narrated = audio?.state === "done";
  const inPipe = audio?.state === "running" || audio?.state === "queued" || audio?.state === "paused";
  let audioText = "No audio yet. Narrate it to listen in the app.";
  if (audio?.state === "running") audioText = `${audio.percent ?? 0}% narrated · ${voiceName(audio.voice)} · ${audio.tracks} chapters ready so far.`;
  else if (audio?.state === "queued" || audio?.state === "paused") audioText = `${audio.label} · ${voiceName(audio.voice)}. Reorder or pause it on the Narrate tab.`;
  else if (audio?.state === "failed") audioText = "The last narration stopped with a problem. Choose another copy or try again on the Narrate tab.";
  else if (narrated && detail) audioText = `${voiceName(audio?.voice)} · ${audio?.tracks} tracks · ${fmtDuration(detail.seconds)}.`;

  const source = detail?.source;
  const textLine = item?.hasEpub
    ? `${source?.label ?? "An EPUB kept on the server"}${source?.keptBytes ? ` · ${fmtBytes(source.keptBytes)}` : ""}${source?.chapters ? ` · about ${source.chapters} chapters` : ""}`
    : item?.manga
      ? "This book is read as manga pages. Add a text EPUB or PDF only if you also want it narrated."
      : detail?.free
        ? `No text kept yet. A free edition was found: ${detail.free.label}.`
        : "No text yet. Drop in an EPUB or PDF, or pick a copy below.";

  const candidates = options?.candidates ?? [];
  const likely = candidates.filter((c) => c.level !== "unlikely");
  const unlikely = candidates.filter((c) => c.level === "unlikely");
  const shownCopies = showUnlikely ? [...likely, ...unlikely] : likely;
  let copiesNote = "";
  if (options) {
    if (options.free?.clean) copiesNote = `Not needed: there is a free edition, ${options.free.label}.`;
    else if (options.archiveFailed) copiesNote = "Internet Archive didn’t answer just now.";
    else if (!candidates.length)
      copiesNote =
        options.access === "borrowable" || options.access === "printdisabled"
          ? "Internet Archive only lends this book, so it can’t be fetched, and no member has uploaded a copy."
          : "Nothing on Internet Archive for this book. Drop in your own EPUB or PDF above.";
    else if (!likely.length) copiesNote = "No good match: the copies found look like other works.";
  }

  return (
    <>
      <button type="button" className={`sx-scrim ${leaving ? "sx-out" : ""}`} tabIndex={-1} aria-label="Close the book panel" onClick={close} />
      <aside ref={panel} className={`sx-drawer ${leaving ? "sx-out" : ""}`} role="dialog" aria-modal="true" aria-labelledby="drawer-title" onKeyDown={onKeyDown}>
        <div className="sx-dr-head">
          <div style={{ position: "relative", flex: "none" }}>
            {book ? (
              <>
                <Glow color={book.color} />
                <SCover book={book} w={92} h={138} typo="sx-mid" />
              </>
            ) : (
              <div className="sx-sk" style={{ width: 92, height: 138, borderRadius: 10 }} />
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1, position: "relative" }}>
            <p className="sx-eyebrow">{book ? (book.shelf ?? "In your library") : "Opening…"}</p>
            <h2 id="drawer-title" className="sx-disp" style={{ fontSize: 30, lineHeight: 1.08, marginTop: 6 }}>
              {book?.title ?? (error ? "Not found" : "")}
            </h2>
            {book ? (
              <p className="sx-sub" style={{ marginTop: 4 }}>
                {book.author}
                {book.year ? ` · ${book.year}` : ""}
              </p>
            ) : null}
            {book ? (
              <Link href={`/book/${encodeURIComponent(book.id)}`} className="sx-extlink" style={{ marginTop: 8 }}>
                Open in Bookly
                <SIcon name="right" />
              </Link>
            ) : null}
          </div>
          <button type="button" id="drawer-close" className="sx-btn sx-ib" style={{ borderColor: "rgba(255,255,255,.1)", position: "relative" }} aria-label="Close" onClick={close}>
            <SIcon name="close" />
          </button>
        </div>

        {error ? (
          <div className="sx-noticebar sx-bad" role="alert">
            <SIcon name="alert" />
            <span>{error}</span>
          </div>
        ) : null}

        {item && book && audio ? (
          <>
            {!(item.manga && !item.hasEpub) ? (
              <Link href={`/admin?book=${encodeURIComponent(book.id)}`} className="sx-btn sx-btn-gold sx-btn-xl" style={{ width: "100%" }}>
                <SIcon name="mic" strokeWidth={2} />
                {audio.state === "failed" ? "Choose another copy" : narrated ? "Narrate again" : inPipe ? "Change its text or voice" : "Narrate this"}
              </Link>
            ) : null}

            <section className="sx-dsec" style={{ ["--i" as string]: 1 }} aria-labelledby="dh-audio">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <h3 id="dh-audio">Audio</h3>
                <span className={`sx-pill ${TONE[audio.tone]}`}>{audio.label}</span>
              </div>
              <p className="sx-sub">{audioText}</p>
              {audio.state === "running" ? (
                <div className="sx-track sx-thin" role="progressbar" aria-label="Narration progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={audio.percent ?? 0}>
                  <div className="sx-fill sx-flowing" style={{ width: `${audio.percent ?? 0}%` }} />
                </div>
              ) : null}
              {detail?.firstTrack !== undefined ? (
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 14, background: "#1A1D30" }}>
                  <button
                    type="button"
                    className="sx-miniplay"
                    aria-label={`${info.isPlaying ? "Pause" : "Play"} ${detail.firstTrackTitle ?? "the first track"}`}
                    onClick={() => player.toggle(trackKey, `/api/audio/${encodeURIComponent(bookId)}/${detail.firstTrack}`)}
                  >
                    {info.isPlaying ? <span className="sx-ringer" aria-hidden="true" /> : null}
                    <SIcon name={info.isPlaying ? "pause" : "play"} />
                  </button>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p style={{ font: "700 14px var(--font-manrope)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{detail.firstTrackTitle ?? "Track 1"}</p>
                    <div className="sx-track sx-thin" style={{ marginTop: 6 }}>
                      <div className="sx-fill" style={{ width: `${info.pct}%` }} />
                    </div>
                  </div>
                  <Eq off={!info.isPlaying} />
                  <span className="sx-tnum">{fmtSec(info.isPlaying || info.t > 0 ? info.t : info.d)}</span>
                </div>
              ) : null}
              {audio.tracks > 0 ? (
                asking === "audio" ? (
                  <div className="sx-confirm" role="alert">
                    <span className="sx-q">Remove the narrated audio for {book.title}? The text stays. This can’t be undone.</span>
                    <button type="button" className="sx-btn sx-btn-sm sx-btn-danger" disabled={working === "audio"} onClick={() => void removeAudio()}>
                      {working === "audio" ? "Removing…" : "Remove"}
                    </button>
                    <button type="button" className="sx-btn sx-btn-sm" onClick={() => setAsking(null)}>
                      Keep
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Link href={`/listen/${encodeURIComponent(book.id)}`} className="sx-btn sx-btn-sm">
                      <SIcon name="headphones" />
                      Listen and read along
                    </Link>
                    {item.hasEpub && !inPipe ? (
                      <Link href={`/admin?book=${encodeURIComponent(book.id)}&step=2`} className="sx-btn sx-btn-sm">
                        Re-narrate in another voice
                      </Link>
                    ) : null}
                    {!inPipe ? (
                      <button type="button" className="sx-btn sx-btn-sm sx-btn-danger" onClick={() => setAsking("audio")}>
                        Remove audio
                      </button>
                    ) : null}
                  </div>
                )
              ) : inPipe || audio.state === "failed" ? (
                <div>
                  <Link href="/admin" className="sx-btn sx-btn-sm">
                    Open the queue
                  </Link>
                </div>
              ) : null}
            </section>

            <section className="sx-dsec" style={{ ["--i" as string]: 2 }} aria-labelledby="dh-text">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <h3 id="dh-text">Text</h3>
                <span className={`sx-pill ${item.hasEpub ? "sx-b-violet" : "sx-b-none"}`}>{item.text?.label ?? (item.manga ? "Pages, not text" : "Needs a text")}</span>
              </div>
              <p className="sx-sub">{textLine}</p>
              <TextDrop
                variant="panel"
                file={textFile}
                status={textStatus}
                label={item.hasEpub ? "Replace the text with an EPUB or PDF" : "Upload the book’s EPUB or PDF"}
                title={item.hasEpub ? "Replace the text: drop an EPUB or PDF" : "Drop the book’s EPUB or PDF here"}
                hint="Or click to choose · up to 100 MB · no DRM. Kept as the text; narrate it with the button above."
                onFile={(f) => void uploadText(f)}
                onProblem={(message) => toast(message, { kind: "danger" })}
              />
              {options?.free && source?.kind !== "free" ? (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="sx-btn sx-btn-sm" style={{ whiteSpace: "normal", textAlign: "left", maxWidth: "100%" }} disabled={working !== null || textStatus?.kind === "progress" || textStatus?.kind === "working"} onClick={() => void adoptText({ kind: "free" }, options.free!.label)}>
                    {working === "free" ? "Fetching…" : `Use the free edition · ${options.free.label}`}
                  </button>
                </div>
              ) : null}
            </section>

            {!(item.manga && !item.hasEpub) ? (
              <section className="sx-dsec" style={{ ["--i" as string]: 3 }} aria-labelledby="dh-ia">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <h3 id="dh-ia">Internet Archive copies</h3>
                  <span className="sx-pill sx-b-violet">{options ? `${candidates.length} ${candidates.length === 1 ? "copy" : "copies"}` : "Looking…"}</span>
                </div>
                {!options && !optionsError ? (
                  <div role="status" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <p className="sx-looking" style={{ margin: 0 }}>
                      <span className="sx-spinner" />
                      Looking on Internet Archive…
                    </p>
                    <div className="sx-sk" style={{ height: 60, borderRadius: 14 }} />
                    <div className="sx-sk" style={{ height: 60, borderRadius: 14 }} />
                  </div>
                ) : null}
                {optionsError ? (
                  <div className="sx-noticebar sx-bad" role="alert">
                    <SIcon name="alert" />
                    <span style={{ flex: 1 }}>{optionsError}</span>
                    <button type="button" className="sx-btn sx-btn-sm" onClick={() => { setOptionsError(null); void loadOptions(); }}>
                      Try again
                    </button>
                  </div>
                ) : null}
                {options && shownCopies.length ? <p className="sx-muted">Member uploads, best match first. For in-copyright books these are usually unlicensed copies.</p> : null}
                {shownCopies.map((c) => {
                  const pv = previews[c.id] ?? (c.preview ? { loading: false, text: c.preview, where: "middle" as const } : undefined);
                  const isOpen = openPreview.has(c.id);
                  return (
                    <div key={c.id} className={`sx-dcopy ${c.current ? "sx-cur" : ""}`}>
                      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <p className="sx-opt-title" style={{ fontSize: 14 }}>
                            {c.title}
                          </p>
                          <p className="sx-opt-meta2">
                            {c.creator ? `by ${c.creator}` : "No creator listed"} · {c.language ?? "Language not listed"} · {num(c.downloads)} downloads
                          </p>
                          <p className="sx-opt-meta2">
                            {c.fromScans
                              ? c.textBytes
                                ? `Page scans · ${fmtBytes(c.bytes)} → about ${fmtBytes(c.textBytes)} kept`
                                : `Page scans · ${fmtBytes(c.bytes)} · only the text is kept`
                              : `EPUB as uploaded · ${fmtBytes(c.bytes)}`}
                          </p>
                        </div>
                        <span className={`sx-meter sx-m-${c.level}`}>
                          <span className="sx-mbars" aria-hidden="true">
                            <span />
                            <span />
                            <span />
                          </span>
                          {LEVEL[c.level]}
                          <span className="sr-only"> match</span>
                        </span>
                      </div>
                      <ul className="sx-reasons" style={{ padding: 0 }} aria-label="Why this match">
                        {c.reasons.map((r) => (
                          <li key={r.text} className={r.good > 0 ? "sx-good" : r.good < 0 ? "sx-bad" : ""}>
                            {r.text}
                          </li>
                        ))}
                      </ul>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <button type="button" className="sx-linkish" aria-expanded={isOpen} onClick={() => void togglePreview(c)}>
                          <SIcon name="down" strokeWidth={2} />
                          {isOpen ? "Hide the preview" : "Preview the text"}
                        </button>
                        <a className="sx-extlink" href={c.pageUrl} target="_blank" rel="noreferrer">
                          Internet Archive
                          <SIcon name="external" />
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                        {c.current ? (
                          <span className="sx-pill sx-b-ok" style={{ marginLeft: "auto" }}>
                            Current text
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="sx-btn sx-btn-sm"
                            style={{ marginLeft: "auto" }}
                            disabled={working !== null}
                            onClick={() => void adoptText({ kind: "archive", itemId: c.id }, "this Internet Archive copy")}
                          >
                            {working === `ia:${c.id}` ? "Fetching…" : "Use this copy"}
                          </button>
                        )}
                      </div>
                      {isOpen ? (
                        pv?.loading ? (
                          <div className="sx-preview" role="status" style={{ margin: "4px 0 0" }}>
                            <span className="sx-pv-l">Reading a passage…</span>
                            <div className="sx-sk" style={{ height: 12, width: "90%", marginTop: 6 }} />
                          </div>
                        ) : pv?.text ? (
                          <blockquote className="sx-preview" style={{ margin: "4px 0 0" }}>
                            <span className="sx-pv-l">{pv.where === "middle" ? "A passage from the middle" : pv.where === "early" ? "A passage from early on" : "The opening"}</span>
                            {pv.text}
                          </blockquote>
                        ) : (
                          <p className="sx-muted">{pv?.reason ?? "No text preview."}</p>
                        )
                      ) : null}
                    </div>
                  );
                })}
                {options && unlikely.length ? (
                  <div>
                    <button type="button" className="sx-linkish" aria-expanded={showUnlikely} onClick={() => setShowUnlikely((v) => !v)}>
                      <SIcon name="down" strokeWidth={2} />
                      {showUnlikely ? "Hide" : "Show"} {unlikely.length} unlikely {unlikely.length === 1 ? "match" : "matches"}
                    </button>
                  </div>
                ) : null}
                {copiesNote ? <p className="sx-sub">{copiesNote}</p> : null}
                {options?.archiveFailed ? (
                  <div>
                    <button type="button" className="sx-btn sx-btn-sm" onClick={() => { setOptions(null); void loadOptions(true); }}>
                      Look again
                    </button>
                  </div>
                ) : null}
              </section>
            ) : null}

            <section className="sx-dsec" style={{ ["--i" as string]: 4 }} aria-labelledby="dh-manga">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <h3 id="dh-manga">Manga pages</h3>
                <span className={`sx-pill ${item.manga ? "sx-b-gold" : "sx-b-none"}`}>{item.manga ? (item.manga.direction === "rtl" ? "Right to left" : "Left to right") : "None"}</span>
              </div>
              <p className="sx-sub">
                {item.manga
                  ? `${item.manga.pages} pages${detail?.mangaFile ? ` · ${detail.mangaFile.format.toUpperCase()} · ${fmtBytes(detail.mangaFile.bytes)}` : ""}${item.manga.opened ? ` · you’re on page ${item.manga.page}` : " · not opened yet"}.`
                  : "Add the pages as a CBZ (or an EPUB of page pictures) to read this as manga or a comic."}
              </p>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <span className="sx-lbl" style={{ margin: 0 }}>
                  Reading direction
                </span>
                <div className="sx-seg" role="group" aria-label="Reading direction">
                  <span className="sx-seg-thumb" style={{ transform: `translateX(${direction === "rtl" ? 0 : 100}%)` }} aria-hidden="true" />
                  <button type="button" aria-pressed={direction === "rtl"} onClick={() => void setDir("rtl")}>
                    Right to left
                  </button>
                  <button type="button" aria-pressed={direction === "ltr"} onClick={() => void setDir("ltr")}>
                    Left to right
                  </button>
                </div>
              </div>
              {cbzPct !== null ? (
                <div role="status">
                  <p style={{ font: "700 14px var(--font-manrope)", marginBottom: 8 }}>
                    Uploading {cbz?.name} · {cbzPct}%
                  </p>
                  <div className="sx-track">
                    <div className="sx-fill" style={{ width: `${cbzPct}%`, background: "#F5B544" }} />
                  </div>
                </div>
              ) : (
                <>
                  <label className="sx-dz">
                    <input
                      type="file"
                      accept=".cbz,.zip,.epub,application/vnd.comicbook+zip,application/zip,application/epub+zip"
                      aria-label="Upload manga pages as a CBZ file"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f) return;
                        if (/\.(cbz|zip|epub)$/i.test(f.name)) setCbz(f);
                        else toast(/\.cbr$/i.test(f.name) ? MANGA_RESULTS.cbr : "That isn’t a CBZ file", { kind: "danger" });
                      }}
                    />
                    <span className="sx-dzicon">
                      <SIcon name="pages" />
                    </span>
                    <span style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                      <span className="sx-opt-title">{cbz ? "Ready to upload" : item.manga ? "Replace the pages with a CBZ" : "Drop a CBZ here or click to choose"}</span>
                      {cbz ? (
                        <span>
                          <span className="sx-fchip">
                            <span className="sx-nm">{cbz.name}</span>
                            <span className="sx-sz">{fmtBytes(cbz.size)}</span>
                          </span>
                        </span>
                      ) : null}
                      <span className="sx-opt-meta2">A .cbz of page images, up to 250 MB</span>
                    </span>
                  </label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {cbz ? (
                      <button type="button" className="sx-btn sx-btn-sm sx-btn-gold" onClick={() => void uploadCbz()}>
                        <SIcon name="upload" />
                        Upload pages
                      </button>
                    ) : null}
                    {item.manga ? (
                      <Link href={`/read/${encodeURIComponent(book.id)}`} className="sx-btn sx-btn-sm">
                        <SIcon name="pages" />
                        {item.manga.opened ? "Read" : "Start reading"}
                      </Link>
                    ) : null}
                    {item.manga && asking !== "manga" ? (
                      <button type="button" className="sx-btn sx-btn-sm sx-btn-danger" onClick={() => setAsking("manga")}>
                        Remove pages
                      </button>
                    ) : null}
                  </div>
                  {asking === "manga" ? (
                    <div className="sx-confirm" role="alert">
                      <span className="sx-q">Remove the manga pages for {book.title}? This can’t be undone.</span>
                      <button type="button" className="sx-btn sx-btn-sm sx-btn-danger" disabled={working === "manga"} onClick={() => void removeManga()}>
                        {working === "manga" ? "Removing…" : "Remove"}
                      </button>
                      <button type="button" className="sx-btn sx-btn-sm" onClick={() => setAsking(null)}>
                        Keep
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </section>
          </>
        ) : !error ? (
          <div role="status" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {[0, 1, 2].map((k) => (
              <div key={k} className="sx-sk" style={{ height: 120, borderRadius: 20 }} />
            ))}
          </div>
        ) : null}
      </aside>
    </>
  );
}
