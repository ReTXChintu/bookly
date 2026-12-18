"use client";

import { useEffect, useRef, useState } from "react";
import {
  fmtBytes,
  fmtMin,
  num,
  voiceMinutes,
  voiceName,
  type Candidate,
  type Place,
  type Rail,
  type StartFacts,
  type StudioBook,
  type TextOptions,
  type VoiceId,
} from "@/lib/studio-shared";
import { getJson, postJson, reducedMotion, uploadWithProgress } from "../api";
import { Glow, SCover } from "../Cover";
import { SIcon } from "../Icons";
import { TextDrop, textKind } from "../TextDrop";
import { useToast } from "../Toaster";
import { usePlayer } from "../usePlayer";
import { VoicePicker } from "./Voices";

type Preview = { loading: boolean; text?: string; where?: "start" | "early" | "middle"; reason?: string };
type PhaseState = "pending" | "active" | "done" | "failed";
type Run = { phases: { label: string; state: PhaseState }[]; pct: number; ready?: string; error?: string };
const LEVEL = { strong: "Strong", possible: "Possible", unlikely: "Unlikely" } as const;

function focusLater(id: string, ms = 420) {
  window.setTimeout(() => document.getElementById(id)?.focus({ preventScroll: true }), ms);
}

function wordsLabel(chars?: number): string {
  return chars ? `about ${num(Math.max(1, Math.round(chars / 5.8 / 1000)))}k words` : "";
}

function planningDone(facts: StartFacts): string {
  // A long book in a handful of pages has its chapters split later, by headings: count words instead.
  const fewPages = facts.chapters !== undefined && facts.chapters < 8 && (facts.chars ?? 0) > 150_000;
  if (facts.chapters && facts.chapters >= 2 && facts.chapters <= 200 && !fewPages) return `Planned chapters · about ${facts.chapters} found${facts.chars ? `, ${wordsLabel(facts.chars)}` : ""}`;
  return facts.chars ? `Planned chapters · ${wordsLabel(facts.chars)}` : "Planned chapters";
}

/**
 * Narrating one book, in three steps: get the text (the owner's own EPUB or PDF, dropped in at
 * the top; the EPUB already here; a free edition; an Internet Archive copy), choose a voice, then start it first in the
 * queue or at the end. Every option comes from a real lookup; starting reports what really happened.
 */
export function FlowCard({
  book,
  initialStep,
  rail,
  onDone,
  onClose,
}: {
  book: StudioBook;
  initialStep: 1 | 2;
  rail: Rail;
  onDone: (facts: StartFacts, message: string) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const player = usePlayer();
  const [opts, setOpts] = useState<TextOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [choice, setChoice] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [showUnlikely, setShowUnlikely] = useState(false);
  const [voice, setVoice] = useState<VoiceId>("heart");
  const [place, setPlace] = useState<Place>("next");
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [run, setRun] = useState<Run | null>(null);
  const [sending, setSending] = useState(false);
  const [tried, setTried] = useState<Set<string>>(new Set());
  const alive = useRef(true);

  const load = async (refresh = false) => {
    try {
      const data = await getJson<TextOptions>(`/admin/api/options?id=${encodeURIComponent(book.id)}${refresh ? "&refresh=1" : ""}`);
      if (!alive.current) return;
      setOpts(data);
      setLoadError(null);
      const current = data.existing ? "existing" : null;
      const firstLikely = data.candidates.find((c) => c.level !== "unlikely");
      setChoice((c) => c ?? current ?? (data.free ? "free" : firstLikely ? `ia:${firstLikely.id}` : null));
      if (initialStep === 2 && data.existing) {
        setChoice("existing");
        setVoice(data.narrated?.voice === "heart" || data.job.voice === "heart" ? "emma" : "heart");
        setStep(2);
        focusLater("voice-heart", 500);
      }
    } catch (error) {
      if (alive.current) setLoadError(error instanceof Error ? error.message : "The lookup failed.");
    } finally {
      if (alive.current) setLoading(false);
    }
  };

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one lookup per book; the card is remounted for another
  }, [book.id]);

  const job = opts?.job;
  const candidates: Candidate[] = (opts?.candidates ?? []).map((c) =>
    tried.has(c.id) ? { ...c, level: "unlikely", reasons: [...c.reasons, { text: "Tried just now: it failed", good: -1 }] } : c,
  );
  const likely = candidates.filter((c) => c.level !== "unlikely");
  const unlikely = candidates.filter((c) => c.level === "unlikely");
  const recommended = opts?.existing ? "existing" : opts?.free ? "free" : likely[0] ? `ia:${likely[0].id}` : null;
  const chosenCandidate = choice?.startsWith("ia:") ? candidates.find((c) => `ia:${c.id}` === choice) : undefined;
  const busy = run !== null && !run.error;
  const fileKind = file ? (textKind(file) ?? "EPUB") : "EPUB";
  const running = job?.state === "running";
  const waiting = job?.state === "queued" || job?.state === "paused";

  // --- previews ---------------------------------------------------------------------------
  const togglePreview = async (c: Candidate) => {
    const next = new Set(open);
    if (next.has(c.id)) next.delete(c.id);
    else next.add(c.id);
    setOpen(next);
    if (!next.has(c.id) || previews[c.id] || c.preview) return;
    setPreviews((p) => ({ ...p, [c.id]: { loading: true } }));
    try {
      const data = await getJson<{ text?: string; where: "start" | "early" | "middle"; reason?: string }>(`/admin/api/preview?item=${encodeURIComponent(c.id)}`);
      setPreviews((p) => ({ ...p, [c.id]: { loading: false, ...data } }));
    } catch (error) {
      setPreviews((p) => ({ ...p, [c.id]: { loading: false, reason: error instanceof Error ? error.message : "No preview." } }));
    }
  };

  // --- summaries --------------------------------------------------------------------------
  const sourceShort = (): string => {
    if (choice === "existing") return opts?.existing?.short ?? "the EPUB on the server";
    if (choice === "free") return opts?.free?.label ?? "the free edition";
    if (choice === "upload") return `your ${fileKind}`;
    return "an Internet Archive copy";
  };
  const summary = (): string => {
    if (choice === "existing" && opts?.existing) return `The text already in Bookly · ${opts.existing.label}`;
    if (choice === "free" && opts?.free) return `Free edition · ${opts.free.label}${opts.free.clean ? " · clean text" : " · read from page scans"}`;
    if (choice === "upload" && file) return `Your ${fileKind} · ${file.name} · ${fmtBytes(file.size)}`;
    if (chosenCandidate)
      return `Internet Archive · “${chosenCandidate.title}” · ${chosenCandidate.fromScans ? "from page scans" : `${fmtBytes(chosenCandidate.bytes)} EPUB`} · ${LEVEL[chosenCandidate.level]} match`;
    return "";
  };
  const chars = choice === "existing" ? opts?.existing?.chars : chosenCandidate?.fromScans ? chosenCandidate.textBytes : undefined;

  // --- where it goes in the queue ------------------------------------------------------------
  const others = rail.queue.filter((q) => q.book.id !== book.id);
  const runningOther = rail.running && rail.running.book.id !== book.id ? rail.running : null;
  const offline = rail.narrator.laptop && !rail.narrator.live;
  const showPlace = !waiting && (Boolean(runningOther) || others.length > 0);
  let when: string;
  if (waiting) {
    const mine = rail.queue.find((q) => q.book.id === book.id);
    when = mine?.startsIn == null ? "waits its turn" : mine.startsIn < 1 ? "starts next" : `starts in ~${fmtMin(mine.startsIn)}`;
  } else if (offline) when = "starts when your laptop runs pnpm narrate";
  else if (!runningOther && !others.some((q) => q.state === "queued")) when = "starts right away";
  else if (place === "next") when = runningOther ? `starts in ~${fmtMin(runningOther.minutesLeft ?? runningOther.estMinutes)}` : "starts next";
  else {
    const last = [...others].reverse().find((q) => q.state === "queued" && q.startsIn !== null);
    const end = last ? (last.startsIn ?? 0) + last.estMinutes : runningOther ? (runningOther.minutesLeft ?? runningOther.estMinutes) : 0;
    when = end < 1 ? "starts next" : `starts in ~${fmtMin(end)}`;
  }
  const idle = !runningOther && !others.length;
  let startLabel = idle ? "Start narration now" : "Start narration";
  if (waiting) startLabel = "Update the queued job";
  else if (opts?.narrated) startLabel = "Narrate again";
  const startHint = running
    ? "It is narrating now. Remove it from the queue on the right to start it again."
    : waiting
      ? "Keeps its place in the queue."
      : offline
        ? "The queue waits for your laptop: run pnpm narrate --watch there."
        : idle
          ? "Nothing else is narrating, so it begins at once."
          : place === "next"
            ? "Goes to the top of the queue, after the book narrating now."
            : "Joins the end of the queue.";

  // --- starting ---------------------------------------------------------------------------------
  const planned = (): string[] => {
    if (choice === "existing") return ["Opening the text already in Bookly…", "Planning chapters…"];
    if (choice === "free") return [`Fetching ${opts?.free?.label ?? "the free edition"}…`, "Planning chapters…"];
    if (choice === "upload")
      return [`Uploading your ${fileKind} · ${file?.name ?? ""}…`, fileKind === "PDF" ? "Reading the words in the PDF…" : "Checking the text…", "Planning chapters…"];
    if (chosenCandidate?.fromScans)
      return [`Fetching the copy from Internet Archive · ${fmtBytes(chosenCandidate.bytes)}…`, "Keeping only the text…", "Planning chapters…"];
    return [`Fetching the EPUB from Internet Archive · ${fmtBytes(chosenCandidate?.bytes ?? 0)}…`, "Planning chapters…"];
  };
  const finished = (facts: StartFacts): string[] => {
    const plan = planningDone(facts);
    if (choice === "existing") return [`Opened the text already in Bookly · ${fmtBytes(facts.keptBytes)}`, plan];
    if (choice === "free") return [`Fetched ${opts?.free?.label ?? "the free edition"} · ${fmtBytes(facts.downloadedBytes ?? facts.keptBytes)}`, plan];
    if (choice === "upload")
      return fileKind === "PDF"
        ? [`Uploaded your PDF · ${fmtBytes(facts.downloadedBytes ?? file?.size ?? 0)}`, `Turned it into text · ${fmtBytes(facts.keptBytes)} EPUB, headers and page numbers left out`, plan]
        : [`Uploaded your EPUB · ${fmtBytes(facts.keptBytes)}`, "Checked the text · readable, not copy-protected", plan];
    const got = facts.downloadedBytes ?? chosenCandidate?.bytes ?? facts.keptBytes;
    if (chosenCandidate?.fromScans) return [`Fetched the copy from Internet Archive · ${fmtBytes(got)}`, `Kept only the text · ${fmtBytes(got)} → ${fmtBytes(facts.keptBytes)}`, plan];
    return [`Fetched the EPUB from Internet Archive · ${fmtBytes(got)}`, plan];
  };

  const start = async () => {
    if (busy || !choice || running) return;
    player.stopAll();
    const labels = planned();
    setRun({ phases: labels.map((label, i) => ({ label, state: i === 0 ? "active" : "pending" })), pct: 6 });
    let facts: StartFacts;
    try {
      if (choice === "upload") {
        if (!file) throw new Error("Choose your EPUB or PDF first.");
        const form = new FormData();
        form.set("epub", file);
        form.set("model", voice);
        if (showPlace) form.set("place", place);
        facts = await uploadWithProgress<StartFacts>(`/api/books/${encodeURIComponent(book.id)}/epub?respond=json`, form, (f) =>
          setRun((r) => {
            if (!r) return r;
            // Once every byte is sent, the server reads the file: the next step is the active one.
            const sent = f >= 1;
            return {
              ...r,
              pct: Math.round(f * 70),
              phases: r.phases.map((p, i) =>
                i === 0 ? { label: sent ? `Uploaded your ${fileKind} · ${fmtBytes(file.size)}` : `Uploading your ${fileKind} · ${file.name} · ${Math.round(f * 100)}%`, state: sent ? "done" : "active" } : i === 1 && sent ? { ...p, state: "active" } : p,
              ),
            };
          }),
        );
      } else {
        const source = choice === "existing" ? { kind: "existing" } : choice === "free" ? { kind: "free" } : { kind: "archive", itemId: choice.slice(3) };
        facts = await postJson<StartFacts>("/admin/api/narrate", { bookId: book.id, source, voice, place: showPlace ? place : undefined });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "That did not work.";
      setRun((r) => (r ? { ...r, error: message, phases: r.phases.map((p) => (p.state === "active" ? { ...p, state: "failed" } : p)) } : r));
      return;
    }
    const done = finished(facts);
    const gap = reducedMotion() ? 120 : 560;
    for (let k = 0; k < done.length; k++) {
      setRun((r) =>
        r
          ? {
              ...r,
              pct: Math.round(((k + 1) / done.length) * 100),
              phases: done.map((label, i) => ({ label: i <= k ? label : (r.phases[i]?.label ?? label), state: i <= k ? "done" : i === k + 1 ? "active" : "pending" })),
            }
          : r,
      );
      await new Promise((resolve) => setTimeout(resolve, gap));
    }
    const startsNow = facts.state === "running" || (facts.position === 1 && !rail.running && !offline);
    const ready = facts.updated ? `Updated — keeps its place, #${facts.position} in the queue` : startsNow ? "Ready — narration starts now" : `Ready — #${facts.position} in the queue`;
    setRun((r) => (r ? { ...r, ready, pct: 100 } : r));
    await new Promise((resolve) => setTimeout(resolve, reducedMotion() ? 150 : 700));
    setSending(true);
    await new Promise((resolve) => setTimeout(resolve, reducedMotion() ? 30 : 480));
    const message = facts.updated
      ? `${facts.title} updated in the queue — #${facts.position} · ${voiceName(voice)}`
      : startsNow
        ? `Narration started: ${facts.title}`
        : `${facts.title} joins the queue — #${facts.position}`;
    onDone(facts, message);
  };

  const retryWithAnother = () => {
    if (chosenCandidate) setTried((t) => new Set(t).add(chosenCandidate.id));
    setRun(null);
    setChoice(null);
    setStep(1);
  };

  // --- notes ------------------------------------------------------------------------------------
  let headNote: { text: string; warn: boolean } | null = null;
  if (job?.state === "running") headNote = { text: `Narrating now · ${job.percent}%. To narrate it again, remove it from the queue first.`, warn: false };
  else if (waiting) headNote = { text: `Already #${job?.position} in the queue${job?.state === "paused" ? " (paused)" : ""}. Finishing these steps replaces its text and voice; it keeps its place.`, warn: false };
  else if (job?.state === "failed") headNote = { text: `The last try failed: ${job.error ?? "narration stopped"}. Choose another copy below.`, warn: true };
  else if (opts?.narrated) headNote = { text: `Already narrated (${voiceName(opts.narrated.voice)} · ${opts.narrated.tracks} tracks). Narrating again replaces that audio as soon as you start.`, warn: false };

  const notes: { text: string; tone: "" | "sx-warm" | "sx-cool" }[] = [];
  if (opts) {
    if (opts.manga) notes.push({ text: "This book has manga pages: those are read in the Library. You can still narrate a text edition here.", tone: "sx-cool" });
    if (!opts.existing && !opts.free && !candidates.length && !opts.archiveFailed) {
      notes.push(
        opts.access === "borrowable" || opts.access === "printdisabled"
          ? { text: `Internet Archive only lends ${book.title} (borrowed books can’t be fetched), no member has uploaded a copy, and there is no free edition. Drop in your own EPUB or PDF above.`, tone: "sx-cool" }
          : { text: `Nothing online for ${book.title}: no free edition and no Internet Archive copy. Drop in your own EPUB or PDF above and Bookly takes it from there.`, tone: "sx-warm" },
      );
    }
    if (candidates.length && !likely.length && !opts.existing && !opts.free)
      notes.push(
        tried.size
          ? { text: "The copy you tried didn’t work. Drop in your own EPUB or PDF above, or look through the other copies below.", tone: "sx-warm" }
          : { text: "No good match on Internet Archive: the copies found look like other works. Drop in your EPUB or PDF above, or look through them below.", tone: "sx-warm" },
      );
  }

  const fileHint = "Or click to choose · EPUB or PDF with selectable text · up to 100 MB · no DRM";

  const pickChoice = (key: string) => {
    if (busy) return;
    setChoice(key);
  };
  const chooseText = (key: string) => {
    if (key === "upload" && !file) return;
    player.stopAll();
    setChoice(key);
    setStep(2);
    focusLater(`voice-${voice}`);
  };

  // --- option cards ----------------------------------------------------------------------------------
  const candidateCard = (c: Candidate, i: number) => {
    const key = `ia:${c.id}`;
    const selected = choice === key;
    const preview = previews[c.id] ?? (c.preview ? { loading: false, text: c.preview, where: "middle" as const } : undefined);
    const isOpen = open.has(c.id);
    const kept = c.fromScans
      ? c.textBytes
        ? `${fmtBytes(c.bytes)} download → about ${fmtBytes(c.textBytes)} kept`
        : `${fmtBytes(c.bytes)} download → only the text is kept`
      : `${fmtBytes(c.bytes)} EPUB`;
    return (
      <div key={key} className={`sx-opt ${selected ? "sx-on" : ""} ${c.level === "unlikely" ? "sx-dim" : ""}`} style={{ ["--i" as string]: i }}>
        <button type="button" id={`opt-${c.id}`} className="sx-opt-main" role="radio" aria-checked={selected} onClick={() => pickChoice(key)}>
          <span className="sx-radio" aria-hidden="true" />
          <span className="sx-opt-body">
            <span className="sx-opt-top">
              <span className="sx-src sx-s-violet">Internet Archive</span>
              {recommended === key ? <span className="sx-tag sx-tag-rec">Recommended</span> : null}
              {c.current ? <span className="sx-tag sx-tag-cur">Current text</span> : null}
            </span>
            <span className="sx-opt-title">{c.title}</span>
            <span className="sx-opt-meta">
              {c.creator ? `by ${c.creator}` : "No creator listed"} · {c.language ? c.language : "Language not listed"}
            </span>
            <span className="sx-opt-meta2">{c.fromScans ? "Read from page scans — only the text is kept" : "EPUB as uploaded — clean text"}</span>
            <span className="sx-opt-meta2">
              {kept} · {num(c.downloads)} downloads
            </span>
          </span>
          <span className={`sx-meter sx-m-${c.level}`}>
            <span className="sx-mbars" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            {LEVEL[c.level]}
            <span className="sr-only"> match</span>
          </span>
        </button>
        <ul className="sx-reasons" aria-label="Why this match">
          {c.reasons.map((r) => (
            <li key={r.text} className={r.good > 0 ? "sx-good" : r.good < 0 ? "sx-bad" : ""}>
              {r.text}
            </li>
          ))}
        </ul>
        <div className="sx-opt-foot">
          <button type="button" className="sx-linkish" aria-expanded={isOpen} onClick={() => void togglePreview(c)}>
            <SIcon name="down" strokeWidth={2} />
            {isOpen ? "Hide the preview" : "Preview the text"}
          </button>
          <a className="sx-extlink" href={c.pageUrl} target="_blank" rel="noreferrer">
            Open on Internet Archive
            <SIcon name="external" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
          {selected ? (
            <button type="button" className="sx-btn sx-btn-gold sx-btn-sm sx-use" onClick={() => chooseText(key)} disabled={busy}>
              Use this text
              <SIcon name="right" strokeWidth={2} />
            </button>
          ) : null}
        </div>
        {isOpen ? (
          preview?.loading ? (
            <div className="sx-preview" role="status">
              <span className="sx-pv-l">Reading a passage…</span>
              <div className="sx-sk" style={{ height: 12, width: "92%", marginTop: 6 }} />
              <div className="sx-sk" style={{ height: 12, width: "78%", marginTop: 8 }} />
            </div>
          ) : preview?.text ? (
            <blockquote className="sx-preview">
              <span className="sx-pv-l">{preview.where === "middle" ? "A passage from the middle of this copy" : preview.where === "early" ? "A passage from early in this copy" : "The opening of this copy"}</span>
              {preview.text}
            </blockquote>
          ) : (
            <p className="sx-muted" style={{ padding: "0 18px 16px 54px" }}>
              {preview?.reason ?? "No text preview for this copy."}
            </p>
          )
        ) : null}
      </div>
    );
  };

  const items: React.ReactNode[] = [];
  let i = 0;
  if (opts) {
    // The owner's own file comes first: compact when there is something online, the main option when not.
    const nothingOnline = !opts.existing && !opts.free && !likely.length;
    const upSelected = choice === "upload" && Boolean(file);
    items.push(
      <div key="upload" className={`sx-opt sx-up ${upSelected ? "sx-on" : ""}`} style={{ ["--i" as string]: i++ }}>
        <TextDrop
          variant={nothingOnline ? "big" : "row"}
          file={file}
          selected={upSelected}
          disabled={busy}
          label="Upload your own EPUB or PDF"
          eyebrow={nothingOnline ? undefined : "Your own file"}
          title={file ? `Your ${fileKind} is ready` : nothingOnline ? "Drop your EPUB or PDF here" : "Have the book? Drop an EPUB or PDF"}
          hint={file ? "Drop or click to choose another file" : fileHint}
          onFile={(f) => {
            setFile(f);
            setChoice("upload");
          }}
          onProblem={(message) => toast(message, { kind: "danger" })}
        />
        {upSelected ? (
          <div className="sx-opt-foot" style={{ paddingLeft: 18 }}>
            {fileKind === "PDF" ? <span className="sx-opt-meta2">Bookly turns the PDF into text and leaves out headers and page numbers.</span> : null}
            <button type="button" className="sx-btn sx-btn-gold sx-btn-sm sx-use" onClick={() => chooseText("upload")}>
              Use this file
              <SIcon name="right" strokeWidth={2} />
            </button>
          </div>
        ) : null}
      </div>,
    );
    for (const note of notes)
      items.push(
        <p key={`n${i}`} className={`sx-onote ${note.tone}`} style={{ ["--i" as string]: i++ }}>
          <SIcon name="info" />
          <span>{note.text}</span>
        </p>,
      );
    if (opts.existing) {
      const ex = opts.existing;
      const selected = choice === "existing";
      items.push(
        <div key="existing" className={`sx-opt ${selected ? "sx-on" : ""}`} style={{ ["--i" as string]: i++ }}>
          <button type="button" className="sx-opt-main" role="radio" aria-checked={selected} onClick={() => pickChoice("existing")}>
            <span className="sx-radio" aria-hidden="true" />
            <span className="sx-opt-body">
              <span className="sx-opt-top">
                <span className="sx-src sx-s-ok">Already in Bookly</span>
                {recommended === "existing" ? <span className="sx-tag sx-tag-rec">Recommended</span> : null}
                <span className="sx-tag sx-tag-cur">Current text</span>
              </span>
              <span className="sx-opt-title">{ex.label}</span>
              <span className="sx-opt-meta">
                {fmtBytes(ex.bytes)} EPUB{ex.chapters ? ` · about ${ex.chapters} chapters` : ""}
                {ex.chars ? ` · ${wordsLabel(ex.chars)}` : ""}
              </span>
              <span className="sx-opt-meta2">No download needed</span>
            </span>
          </button>
          <div className="sx-opt-foot">
            {selected ? (
              <button type="button" className="sx-btn sx-btn-gold sx-btn-sm sx-use" onClick={() => chooseText("existing")} disabled={busy}>
                Use this text
                <SIcon name="right" strokeWidth={2} />
              </button>
            ) : null}
          </div>
        </div>,
      );
    }
    if (opts.free) {
      const fr = opts.free;
      const selected = choice === "free";
      items.push(
        <div key="free" className={`sx-opt ${selected ? "sx-on" : ""}`} style={{ ["--i" as string]: i++ }}>
          <button type="button" className="sx-opt-main" role="radio" aria-checked={selected} onClick={() => pickChoice("free")}>
            <span className="sx-radio" aria-hidden="true" />
            <span className="sx-opt-body">
              <span className="sx-opt-top">
                <span className="sx-src sx-s-gold">Free edition</span>
                {recommended === "free" ? <span className="sx-tag sx-tag-rec">Recommended</span> : null}
              </span>
              <span className="sx-opt-title">{fr.label}</span>
              <span className="sx-opt-meta">{book.author} · public domain</span>
              <span className="sx-opt-meta2">{fr.clean ? "Clean text · legal and free" : "Read from page scans — may narrate less smoothly"}</span>
            </span>
          </button>
          <div className="sx-opt-foot">
            <a className="sx-extlink" href={fr.pageUrl} target="_blank" rel="noreferrer">
              See it online
              <SIcon name="external" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            {selected ? (
              <button type="button" className="sx-btn sx-btn-gold sx-btn-sm sx-use" onClick={() => chooseText("free")} disabled={busy}>
                Use this text
                <SIcon name="right" strokeWidth={2} />
              </button>
            ) : null}
          </div>
        </div>,
      );
    }
    if (likely.length)
      items.push(
        <p key="license" className="sx-onote" style={{ ["--i" as string]: i++ }}>
          <SIcon name="info" />
          <span>Internet Archive copies are member uploads. For in-copyright books they are usually unlicensed copies. Lending copies are never used.</span>
        </p>,
      );
    for (const c of likely) items.push(candidateCard(c, i++));
    if (unlikely.length) {
      items.push(
        <div key="toggle">
          <button type="button" className="sx-linkish" aria-expanded={showUnlikely} onClick={() => setShowUnlikely((v) => !v)}>
            <SIcon name="down" strokeWidth={2} />
            {showUnlikely ? "Hide" : "Show"} {unlikely.length} unlikely {unlikely.length === 1 ? "match" : "matches"}
          </button>
        </div>,
      );
      if (showUnlikely) for (const c of unlikely) items.push(candidateCard(c, i++));
    }
    if (opts.archiveFailed)
      items.push(
        <div key="iafail" className="sx-onote sx-cool" style={{ ["--i" as string]: i++, alignItems: "center" }}>
          <SIcon name="alert" />
          <span style={{ flex: 1 }}>Internet Archive didn’t answer just now, so its copies are missing.</span>
          <button
            type="button"
            className="sx-btn sx-btn-sm"
            onClick={() => {
              setLoading(true);
              void load(true);
            }}
          >
            Look again
          </button>
        </div>,
      );
  }

  const s1done = step > 1;
  const s2done = step > 2;
  const phases = run?.phases ?? [];

  return (
    <section className={`sx-flow ${sending ? "sx-sending" : ""}`} aria-labelledby="flow-title">
      <div className="sx-flow-head">
        <div className="sx-fh-cover">
          <Glow color={book.color} />
          <SCover book={book} w={100} h={150} typo="sx-mid" />
        </div>
        <div className="sx-fh-text">
          <p className="sx-eyebrow">Narrate</p>
          <h2 id="flow-title" className="sx-disp" style={{ fontSize: "clamp(28px, 4vw, 38px)", lineHeight: 1.05 }}>
            {book.title}
          </h2>
          <p className="sx-sub">
            {book.author}
            {book.year ? ` · ${book.year}` : ""}
            {book.shelf ? ` · ${book.shelf}` : ""}
          </p>
          {headNote ? (
            <p className={`sx-fh-note ${headNote.warn ? "sx-warn" : ""}`}>
              <SIcon name="info" />
              <span>{headNote.text}</span>
            </p>
          ) : null}
        </div>
        <button type="button" className="sx-btn sx-btn-quiet sx-btn-sm" style={{ position: "relative" }} disabled={busy} onClick={onClose}>
          <SIcon name="back" />
          Change book
        </button>
      </div>

      <div className="sx-steps">
        {/* step 1 */}
        <div className={`sx-step ${s1done ? "sx-done" : "sx-active"}`}>
          <span className="sx-conn" aria-hidden="true">
            <span className="sx-conn-fill" />
          </span>
          <span className="sx-num" aria-hidden="true">
            {s1done ? <SIcon name="check" strokeWidth={2.6} /> : "1"}
          </span>
          <div className="sx-step-h">
            <div className="sx-step-ht">
              <h3 className="sx-step-t">Get the text</h3>
              {s1done ? <p className="sx-step-sum">{summary()}</p> : <p className="sx-step-hint">Your own EPUB or PDF, a free edition, or an Internet Archive copy.</p>}
            </div>
            {s1done && !busy ? (
              <button
                type="button"
                className="sx-btn sx-btn-sm"
                aria-label="Change where the text comes from"
                onClick={() => {
                  player.stopAll();
                  setRun(null);
                  setStep(1);
                }}
              >
                Change
              </button>
            ) : null}
          </div>
          {!s1done ? (
            <div className="sx-step-b">
              {loading ? (
                <div role="status">
                  <p className="sx-looking">
                    <span className="sx-spinner" />
                    Looking on Project Gutenberg and Internet Archive…
                  </p>
                  {[64, 72, 54].map((w, k) => (
                    <div key={k} className="sx-sk-card">
                      <div className="sx-sk" style={{ width: "22%", height: 10 }} />
                      <div className="sx-sk" style={{ width: `${w}%`, height: 16 }} />
                      <div className="sx-sk" style={{ width: "40%", height: 12 }} />
                    </div>
                  ))}
                </div>
              ) : loadError ? (
                <div className="sx-noticebar sx-bad" role="alert">
                  <SIcon name="alert" />
                  <span style={{ flex: 1 }}>{loadError}</span>
                  <button
                    type="button"
                    className="sx-btn sx-btn-sm"
                    onClick={() => {
                      setLoading(true);
                      void load();
                    }}
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <div className="sx-opts" role="radiogroup" aria-label="Where the text comes from">
                  {items}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* step 2 */}
        <div className={`sx-step ${s2done ? "sx-done" : step === 2 ? "sx-active" : "sx-locked"}`}>
          <span className="sx-conn" aria-hidden="true">
            <span className="sx-conn-fill" />
          </span>
          <span className="sx-num" aria-hidden="true">
            {s2done ? <SIcon name="check" strokeWidth={2.6} /> : "2"}
          </span>
          <div className="sx-step-h">
            <div className="sx-step-ht">
              <h3 className="sx-step-t">Choose a voice</h3>
              {s2done ? (
                <p className="sx-step-sum">{voiceName(voice)}</p>
              ) : step === 2 ? (
                <p className="sx-step-hint">Play a sample first. Only one plays at a time.</p>
              ) : (
                <p className="sx-step-hint">Opens once the text is picked.</p>
              )}
            </div>
            {s2done && !busy ? (
              <button type="button" className="sx-btn sx-btn-sm" aria-label="Change the voice" onClick={() => setStep(2)}>
                Change
              </button>
            ) : null}
          </div>
          {step === 2 ? (
            <div className="sx-step-b">
              <VoicePicker voice={voice} onVoice={setVoice} chars={chars} />
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
                <button
                  type="button"
                  className="sx-btn sx-btn-gold"
                  onClick={() => {
                    player.stopAll();
                    setStep(3);
                    focusLater("start-btn", 450);
                  }}
                >
                  Continue with {voiceName(voice)}
                  <SIcon name="right" strokeWidth={2} />
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* step 3 */}
        <div className={`sx-step ${step === 3 ? "sx-active" : "sx-locked"}`}>
          <span className="sx-num" aria-hidden="true">
            3
          </span>
          <div className="sx-step-h">
            <div className="sx-step-ht">
              <h3 className="sx-step-t">Narrate</h3>
              {step < 3 ? <p className="sx-step-hint">One button, once the voice is set.</p> : null}
            </div>
          </div>
          {step === 3 ? (
            <div className="sx-step-b" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="sx-sum3">
                <div style={{ flex: "1 1 280px", minWidth: 0 }}>
                  <p className="sx-big">
                    {book.title}, read by {voiceName(voice)}
                  </p>
                  <p className="sx-sub" style={{ marginTop: 4 }}>
                    From {sourceShort()} · {chars ? `about ${fmtMin(voiceMinutes(voice, chars))}` : voice === "heart" || voice === "emma" ? "about 30 min for a novel" : "several hours"} · {when}
                  </p>
                </div>
                {showPlace ? (
                  <div className="sx-seg" role="group" aria-label="Where it goes in the queue">
                    <span className="sx-seg-thumb" style={{ transform: `translateX(${place === "next" ? 0 : 100}%)` }} aria-hidden="true" />
                    <button type="button" aria-pressed={place === "next"} disabled={busy} onClick={() => setPlace("next")}>
                      Start next
                    </button>
                    <button type="button" aria-pressed={place === "end"} disabled={busy} onClick={() => setPlace("end")}>
                      Add to end of queue
                    </button>
                  </div>
                ) : null}
              </div>
              {!run ? (
                <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                  <button type="button" id="start-btn" className="sx-btn sx-btn-gold sx-btn-xl" onClick={() => void start()} disabled={running}>
                    <SIcon name="play" />
                    {running ? "Narrating now" : startLabel}
                  </button>
                  <p className="sx-muted" style={{ flex: "1 1 220px" }}>
                    {startHint}
                  </p>
                </div>
              ) : (
                <div className="sx-phases" role="status" aria-live="polite">
                  {phases.map((ph, k) => (
                    <div key={k} className={`sx-ph sx-${ph.state === "failed" ? "failed" : ph.state}`}>
                      <span className="sx-phi">
                        {ph.state === "done" ? <SIcon name="check" strokeWidth={2.4} /> : null}
                        {ph.state === "active" ? <span className="sx-spinner" /> : null}
                        {ph.state === "failed" ? <SIcon name="alert" strokeWidth={2} /> : null}
                      </span>
                      <span>{ph.label}</span>
                    </div>
                  ))}
                  {run.ready ? (
                    <div className="sx-ph sx-ready">
                      <span className="sx-phi">
                        <SIcon name="check" strokeWidth={2.4} />
                      </span>
                      <span>{run.ready}</span>
                    </div>
                  ) : null}
                  {run.error ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 4 }}>
                      <p style={{ font: "600 14px/1.5 var(--font-manrope)", color: "#FFB0A6" }} role="alert">
                        {run.error}
                      </p>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button type="button" className="sx-btn sx-btn-sm sx-btn-gold" onClick={retryWithAnother}>
                          {chosenCandidate ? "Choose another copy" : "Choose another text"}
                        </button>
                        <button type="button" className="sx-btn sx-btn-sm" onClick={() => setRun(null)}>
                          Try again
                        </button>
                      </div>
                    </div>
                  ) : null}
                  <div className="sx-phbar" aria-hidden="true">
                    <span className={run.error ? "sx-bad" : ""} style={{ width: `${run.pct}%` }} />
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
