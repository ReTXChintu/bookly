import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { hoursMinutes, plural } from "@/components/format";
import { AudioChapters } from "@/components/reader/AudioChapters";
import { Glyph } from "@/components/reader/Glyph";
import { VOICES, listTracks, startPoint, type AudioStatus } from "@/lib/audio";

function duration(minutes: number): string {
  return minutes >= 90 ? `about ${Math.round(minutes / 60)} hours` : `about ${minutes} min`;
}

/**
 * The audiobook card on a book's page, for listening: who reads it, the way into the player, how
 * far you got and every chapter. Uploading and narrating are done in Admin.
 */
export function AudioPanel({ bookId, status }: { bookId: string; status: AudioStatus }) {
  const busy = status.state === "queued" || status.state === "running";
  const tracks = listTracks(bookId);
  const total = tracks.reduce((sum, track) => sum + track.seconds, 0);
  const voice = VOICES.find((v) => v.id === status.model)?.label.split(" (")[0];
  const manage = `/admin/books/${encodeURIComponent(bookId)}#audiobook`;

  if (tracks.length === 0 && !busy && status.state !== "paused") {
    return (
      <section id="audiobook" aria-labelledby="audio-heading" className="scroll-mt-4 rounded-[20px] border border-border bg-surface p-[22px]">
        <h2 id="audio-heading" className="font-display text-[22px] font-semibold">Audiobook</h2>
        <p className="mt-1.5 text-sm text-body">Not narrated yet. Upload an EPUB or PDF, or pick a free edition, and choose a voice in Admin.</p>
        <Link href={manage} className="mt-3.5 inline-flex min-h-11 items-center rounded-[14px] bg-violet-soft px-[18px] text-sm font-bold text-violet transition hover:brightness-125 active:scale-[0.97]">
          Narrate it in Admin
        </Link>
      </section>
    );
  }

  // Where listening stopped, as a share of what has been narrated.
  const point = tracks.length ? startPoint(bookId) : undefined;
  const at = point ? tracks.find((track) => track.index === point.track) : undefined;
  const heard = at && point ? tracks.filter((t) => t.index < at.index).reduce((sum, t) => sum + t.seconds, 0) + Math.min(point.position, at.seconds) : 0;
  const heardPercent = total ? Math.round((heard / total) * 100) : 0;

  return (
    <section id="audiobook" aria-labelledby="audio-heading" className="scroll-mt-4 rounded-[20px] border border-[rgba(169,155,255,0.25)] bg-surface p-[22px]">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-violet-soft text-violet">
          <Glyph name="headphones" size={22} />
        </span>
        <div className="min-w-0">
          <h2 id="audio-heading" className="font-display text-[22px] font-semibold">Audiobook</h2>
          <p className="mt-0.5 text-[13px] text-body">
            {voice ? `Read by ${voice} · ` : ""}
            {tracks.length ? `${plural(tracks.length, "track")} · ${hoursMinutes(total)}` : "No chapters ready yet"}
            {busy ? ` · ${status.tracksReady} of ${status.tracksTotal} ready` : ""}
          </p>
        </div>
      </div>

      {tracks.length > 0 ? (
        <Link
          href={`/listen/${encodeURIComponent(bookId)}`}
          className="mt-4 flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-violet text-[15px] font-extrabold text-violet-contrast transition hover:brightness-110 active:scale-[0.97]"
        >
          <Glyph name="play" size={18} />
          {at ? "Carry on listening" : "Listen and read along"}
        </Link>
      ) : null}

      {at ? (
        <div className="mt-3.5 flex flex-col gap-2">
          <div className="flex justify-between gap-3 text-[13px] text-muted tabular-nums">
            <span className="truncate">{heardPercent}% heard</span>
            <span className="shrink-0">{hoursMinutes(total - heard)} left</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-track" role="progressbar" aria-valuenow={heardPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Listening progress">
            <div className="grow h-full rounded-full bg-violet" style={{ width: `${heardPercent}%` }} />
          </div>
        </div>
      ) : null}

      {tracks.length > 0 ? <AudioChapters bookId={bookId} tracks={tracks.map(({ index, title, seconds }) => ({ index, title, seconds }))} last={point?.track} /> : null}

      {busy ? (
        <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
          <AutoRefresh seconds={30} />
          <div className="flex justify-between text-sm">
            <span className="font-bold">Being narrated</span>
            <span className="text-muted tabular-nums">{status.percent}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-track" role="progressbar" aria-valuenow={status.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Narration progress">
            <div className="h-full rounded-full bg-violet transition-[width] duration-700" style={{ width: `${status.percent}%` }} />
          </div>
          <p className="hint">
            {status.state === "queued"
              ? "In the narration queue."
              : `${status.tracksReady} of ${status.tracksTotal} chapters ready${status.minutesLeft ? ` · ${duration(status.minutesLeft)} left` : ""}. New chapters can be played as soon as they are ready.`}
          </p>
        </div>
      ) : null}
      {status.state === "paused" ? <p className="hint mt-3">Narration is paused part-way.</p> : null}
      {status.state === "failed" ? <p className="hint mt-3">Narration stopped part-way.</p> : null}
    </section>
  );
}
