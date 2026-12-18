"use client";

import Link from "next/link";
import { useState } from "react";
import { fmtDuration, fmtMin, fmtSec, voiceName, type Rail as RailData, type RailItem, type StudioBook } from "@/lib/studio-shared";
import { postJson, reducedMotion } from "../api";
import { SCover, Glow } from "../Cover";
import { Eq, SIcon } from "../Icons";
import { useToast } from "../Toaster";
import { playInfo, usePlayer } from "../usePlayer";

type Undo = { state: string; createdAt: string };

function startLabel(item: RailItem, rail: RailData): { text: string; off: boolean } {
  if (item.state === "paused") return { text: "Paused · skipped until resumed", off: true };
  if (item.startsIn === null) return { text: rail.narrator.laptop && !rail.narrator.live && !rail.running ? "Waits for your laptop" : "Waits for the current book", off: true };
  if (item.startsIn < 1) return { text: rail.running ? "Starts next" : "Starts now", off: false };
  return { text: `Starts in ~${fmtMin(item.startsIn)}`, off: false };
}

/**
 * The right-hand rail: what is narrating, the queue with estimated start times and its
 * controls, narrations that need attention, and what was narrated lately.
 */
export function NarrationRail({
  rail,
  flash,
  onChanged,
  onChoose,
}: {
  rail: RailData;
  flash: string | null;
  onChanged: () => void;
  onChoose: (book: StudioBook) => void;
}) {
  const toast = useToast();
  const player = usePlayer();
  const [order, setOrder] = useState<{ ids: string[]; from: string } | null>(null);
  const [nudge, setNudge] = useState<{ id: string; tick: number } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  // A move shows at once; the next refresh from the server confirms it.
  const signature = rail.queue.map((q) => q.book.id).join(",");
  const queue = (() => {
    if (!order || order.from !== signature) return rail.queue;
    return order.ids.map((id) => rail.queue.find((q) => q.book.id === id)).filter((q): q is RailItem => Boolean(q));
  })().filter((q) => !hidden.has(q.book.id));

  const op = async (bookId: string, name: string, undo?: Undo) => {
    setBusy(bookId + name);
    try {
      return await postJson<{ ok: true; undo?: Undo }>("/admin/api/queue", { bookId, op: name, undo });
    } catch (error) {
      toast(error instanceof Error ? error.message : "That did not work.", { kind: "danger" });
      return undefined;
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  const move = (index: number, dir: -1 | 1) => {
    const ids = queue.map((q) => q.book.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    setOrder({ ids, from: signature });
    setNudge({ id: queue[index].book.id, tick: (nudge?.tick ?? 0) + 1 });
    void op(queue[index].book.id, dir < 0 ? "up" : "down");
  };

  const remove = (item: RailItem) => {
    if (removing) return;
    setRemoving(item.book.id);
    window.setTimeout(
      async () => {
        setHidden((h) => new Set(h).add(item.book.id));
        setRemoving(null);
        const done = await op(item.book.id, "remove");
        setHidden((h) => {
          const next = new Set(h);
          next.delete(item.book.id);
          return next;
        });
        if (done?.undo) {
          const undo = done.undo;
          toast(`Removed ${item.book.title} from the queue`, {
            kind: "danger",
            undo: () => void op(item.book.id, "restore", undo).then(() => toast(`${item.book.title} is back in the queue`, { kind: "info" })),
          });
        }
      },
      reducedMotion() ? 20 : 340,
    );
  };

  const running = rail.running;
  const pillRunning = running ? "sx-b-violet" : "sx-b-none";

  return (
    <aside className="sx-colR" aria-label="Narration">
      <section className={`sx-rcard sx-now ${flash && running && flash === running.book.id ? "sx-flashed" : ""}`} style={{ ["--i" as string]: 0 }} aria-labelledby="h-now">
        <div className="sx-rhead">
          <p id="h-now" className="sx-eyebrow">Now narrating</p>
          {running ? (
            <span className={`sx-pill ${pillRunning}`}>
              <Eq height={12} />
              Live
            </span>
          ) : null}
        </div>
        {running ? (
          <>
            <div className="sx-now-row">
              <div style={{ position: "relative", flex: "none" }}>
                <Glow color={running.book.color} />
                <SCover book={running.book} w={64} h={96} sm />
              </div>
              <div style={{ minWidth: 0, flex: 1, position: "relative" }}>
                <p className="sx-now-t">{running.book.title}</p>
                <p style={{ font: "700 14px/1.4 var(--font-manrope)", color: "#A99BFF", marginTop: 4 }}>
                  {running.chapter ?? `${running.tracksReady} of ${running.tracksTotal || "?"} chapters ready`}
                </p>
                <p className="sx-muted">
                  {voiceName(running.voice)}
                  {running.source ? ` · from ${running.source}` : ""}
                </p>
              </div>
            </div>
            <div style={{ marginTop: 16, position: "relative" }}>
              <div className="sx-track" role="progressbar" aria-label="Narration progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={running.percent}>
                <div className="sx-fill sx-flowing" style={{ width: `${running.percent}%` }}>
                  <span className="sx-glint" />
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 8, font: "700 13px var(--font-manrope)" }}>
                <span>
                  {running.percent}% · {running.tracksReady} of {running.tracksTotal || "?"} chapters
                </span>
                <span style={{ color: "#B7B4C9" }}>{running.minutesLeft ? `about ${fmtMin(running.minutesLeft)} left` : "working it out"}</span>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="sx-btn sx-btn-sm"
                disabled={busy === running.book.id + "pause"}
                onClick={() =>
                  void op(running.book.id, "pause").then((r) => r && toast(`Paused ${running.book.title}. It waits in the queue; the next book starts.`, { kind: "info" }))
                }
              >
                <SIcon name="pause" />
                Pause
              </button>
              {running.tracksReady > 0 ? (
                <Link href={`/listen/${encodeURIComponent(running.book.id)}`} className="sx-btn sx-btn-sm sx-btn-quiet">
                  <SIcon name="headphones" />
                  Listen so far
                </Link>
              ) : null}
              <span className="sx-muted" style={{ alignSelf: "center" }}>
                {rail.narrator.laptop ? "Via your laptop, on the Mac mini" : `On ${rail.narrator.host}`}
              </span>
            </div>
          </>
        ) : (
          <p className="sx-sub">
            {rail.queue.some((q) => q.state === "queued") && rail.narrator.laptop && !rail.narrator.live ? (
              <>
                Nothing is narrating: the queue waits for your laptop. Run <span className="sx-mono" style={{ color: "#F4EFE6" }}>pnpm narrate --watch</span> there.
              </>
            ) : rail.queue.some((q) => q.state === "queued") ? (
              "Starting the next book in the queue…"
            ) : (
              "Nothing is narrating. Start a book on the left and it begins right away."
            )}
          </p>
        )}
      </section>

      <section className="sx-rcard" style={{ ["--i" as string]: 1 }} aria-labelledby="h-queue">
        <div className="sx-rhead">
          <h2 id="h-queue" className="sx-rtitle">
            Queue
          </h2>
          <span className="sx-pill">
            {queue.length} {queue.length === 1 ? "book" : "books"}
          </span>
        </div>
        {queue.length ? (
          <ol className="sx-qlist">
            {queue.map((q, i) => {
              const start = startLabel(q, rail);
              let cls = "";
              if (removing === q.book.id) cls = "sx-removing";
              else if (flash === q.book.id) cls = "sx-arrive";
              else if (nudge?.id === q.book.id) cls = nudge.tick % 2 ? "sx-nudge-a" : "sx-nudge-b";
              if (q.state === "paused") cls += " sx-paused";
              return (
                <li key={q.book.id} id={`qr-${q.book.id}`} className={`sx-qrow ${cls}`} style={{ ["--i" as string]: i }}>
                  <span className="sx-qnum">{i + 1}</span>
                  <SCover book={q.book} w={40} h={60} sm typoStyle={{ fontSize: 7, padding: 3 }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p className="sx-qt">{q.book.title}</p>
                    <p className="sx-qm">
                      {voiceName(q.voice)}
                      {q.source ? ` · ${q.source}` : ""}
                      {q.tracksReady ? ` · ${q.tracksReady} chapters done` : ""}
                    </p>
                    <p className={`sx-qs ${start.off ? "sx-off" : ""}`}>{start.text}</p>
                    <div className="sx-qacts">
                      <button type="button" className="sx-ib" aria-label={`Move ${q.book.title} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                        <SIcon name="up" strokeWidth={2} />
                      </button>
                      <button type="button" className="sx-ib" aria-label={`Move ${q.book.title} down`} disabled={i === queue.length - 1} onClick={() => move(i, 1)}>
                        <SIcon name="down" strokeWidth={2} />
                      </button>
                      <button
                        type="button"
                        className="sx-ib"
                        aria-label={`${q.state === "paused" ? "Resume" : "Pause"} ${q.book.title}`}
                        onClick={() =>
                          void op(q.book.id, q.state === "paused" ? "resume" : "pause").then(
                            (r) => r && toast(q.state === "paused" ? `${q.book.title} is back in line` : `Paused ${q.book.title}. The queue skips it.`, { kind: "info" }),
                          )
                        }
                      >
                        <SIcon name={q.state === "paused" ? "play" : "pause"} />
                      </button>
                      <button type="button" className="sx-ib sx-danger" aria-label={`Remove ${q.book.title} from the queue`} onClick={() => remove(q)}>
                        <SIcon name="trash" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="sx-sub">The queue is empty. Books you start while another is narrating wait here.</p>
        )}
      </section>

      {rail.failed.length ? (
        <section className="sx-rcard sx-attn" style={{ ["--i" as string]: 2 }} aria-labelledby="h-attn">
          <div className="sx-rhead">
            <h2 id="h-attn" className="sx-rtitle" style={{ color: "#FF9A8E" }}>
              Needs attention
            </h2>
            <span className="sx-pill sx-b-danger">{rail.failed.length}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {rail.failed.map((f) => (
              <div key={f.book.id} className="sx-attn-in">
                <SCover book={f.book} w={40} h={60} sm typoStyle={{ fontSize: 8, padding: 3 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <p className="sx-qt">{f.book.title}</p>
                  <p className="sx-qm" style={{ marginTop: 4 }}>
                    {f.error ?? "Narration stopped."}
                  </p>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                    <button type="button" className="sx-btn sx-btn-sm sx-btn-gold" onClick={() => onChoose(f.book)}>
                      Choose another copy
                    </button>
                    <button type="button" className="sx-btn sx-btn-sm" onClick={() => void op(f.book.id, "retry").then((r) => r && toast(`Trying ${f.book.title} again`, { kind: "info" }))}>
                      Try again
                    </button>
                    <button
                      type="button"
                      className="sx-btn sx-btn-sm sx-btn-quiet"
                      onClick={() =>
                        void op(f.book.id, "dismiss").then(
                          (r) => r && toast(`Dismissed ${f.book.title}`, { kind: "info", undo: () => void op(f.book.id, "undismiss") }),
                        )
                      }
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="sx-rcard" style={{ ["--i" as string]: 3 }} aria-labelledby="h-done">
        <div className="sx-rhead">
          <h2 id="h-done" className="sx-rtitle">
            Recently narrated
          </h2>
        </div>
        {rail.done.length ? (
          rail.done.map((d) => {
            const key = `track:${d.book.id}:${d.firstTrack}`;
            const info = playInfo(player, key, 0);
            const canPlay = d.firstTrack !== undefined;
            return (
              <div key={d.book.id} className="sx-done-row">
                <SCover book={d.book} w={40} h={60} sm typoStyle={{ fontSize: 7, padding: 3 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <p className="sx-qt">
                    <Link href={`/listen/${encodeURIComponent(d.book.id)}`} style={{ color: "inherit", textDecoration: "none" }}>
                      {d.book.title}
                    </Link>
                  </p>
                  <p className="sx-qm">
                    {voiceName(d.voice)} · {d.tracks} {d.tracks === 1 ? "track" : "tracks"} · {fmtDuration(d.seconds)}
                  </p>
                  {canPlay && (info.isPlaying || info.t > 0) ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                      <div className="sx-track sx-thin" style={{ flex: 1 }}>
                        <div className="sx-fill" style={{ width: `${info.pct}%` }} />
                      </div>
                      <span className="sx-tnum">{fmtSec(info.t)}</span>
                    </div>
                  ) : null}
                </div>
                {canPlay ? (
                  <button
                    type="button"
                    className="sx-miniplay"
                    aria-label={`${info.isPlaying ? "Pause" : "Play"} the first track of ${d.book.title}`}
                    onClick={() => player.toggle(key, `/api/audio/${encodeURIComponent(d.book.id)}/${d.firstTrack}`)}
                  >
                    {info.isPlaying ? <span className="sx-ringer" aria-hidden="true" /> : null}
                    <SIcon name={info.isPlaying ? "pause" : "play"} />
                  </button>
                ) : null}
              </div>
            );
          })
        ) : (
          <p className="sx-sub">Finished narrations show up here.</p>
        )}
      </section>
    </aside>
  );
}
