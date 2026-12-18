import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Icon } from "@/components/Icon";
import { hoursMinutes, plural } from "@/components/format";
import { VOICES, listTracks, startPoint, type AudioStatus } from "@/lib/audio";

function duration(minutes: number): string {
  return minutes >= 90 ? `about ${Math.round(minutes / 60)} hours` : `about ${minutes} min`;
}

/**
 * The audiobook card on a book's page, for listening: who reads it, the way into the player and how
 * far you got. Uploading and narrating are done in Admin.
 */
export function AudioPanel({ bookId, status }: { bookId: string; status: AudioStatus }) {
  const busy = status.state === "queued" || status.state === "running";
  const tracks = listTracks(bookId);
  const total = tracks.reduce((sum, track) => sum + track.seconds, 0);
  const voice = VOICES.find((v) => v.id === status.model)?.label;
  const manage = `/admin/books/${encodeURIComponent(bookId)}#audiobook`;

  if (tracks.length === 0 && !busy && status.state !== "paused") {
    return (
      <section id="audiobook" className="panel flex scroll-mt-4 flex-col gap-2">
        <h2 className="title-card">Audiobook</h2>
        <p className="text-[15px] text-body">No audiobook yet.</p>
        <Link href={manage} className="link self-start text-sm">Narrate it in Admin</Link>
      </section>
    );
  }

  // Where listening stopped, as a share of what has been narrated.
  const point = tracks.length ? startPoint(bookId) : undefined;
  const at = point ? tracks.find((track) => track.index === point.track) : undefined;
  const heard = at && point ? tracks.filter((t) => t.index < at.index).reduce((sum, t) => sum + t.seconds, 0) + Math.min(point.position, at.seconds) : 0;
  const heardPercent = total ? Math.round((heard / total) * 100) : 0;
  const ready = status.state === "done" || status.state === "none" ? "all chapters ready" : `${status.tracksReady} of ${status.tracksTotal} ready`;

  return (
    <section id="audiobook" className="panel flex scroll-mt-4 flex-col gap-4">
      <h2 className="title-card">Audiobook</h2>
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 text-accent">
          <Icon name="mic" size={22} />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] font-semibold">{voice ? `Read by ${voice}` : "Narrated"}</span>
          <span className="text-[13px] text-muted">
            {tracks.length ? `${plural(tracks.length, "chapter")} · ${hoursMinutes(total)} · ${ready}` : "No chapters ready yet"}
          </span>
        </div>
      </div>

      {tracks.length > 0 ? (
        <Link href={`/listen/${bookId}`} className="btn btn-primary h-[52px] gap-2.5 rounded-[14px] text-base">
          <Icon name="play" size={20} />
          Listen and read along
        </Link>
      ) : null}

      {at ? (
        <div className="flex flex-col gap-2">
          <div className="flex justify-between gap-3 text-[13px] text-muted tabular-nums">
            <span className="truncate">{at.title}</span>
            <span className="shrink-0">{hoursMinutes(total - heard)} left</span>
          </div>
          <div className="bar" role="progressbar" aria-valuenow={heardPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Listening progress">
            <div style={{ width: `${heardPercent}%` }} />
          </div>
        </div>
      ) : null}

      {busy ? (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <AutoRefresh seconds={30} />
          <div className="flex justify-between text-sm">
            <span className="font-semibold">Being narrated</span>
            <span className="text-muted tabular-nums">{status.percent}%</span>
          </div>
          <div className="bar" role="progressbar" aria-valuenow={status.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Narration progress">
            <div style={{ width: `${status.percent}%` }} />
          </div>
          <p className="hint">
            {status.state === "queued"
              ? "In the narration queue."
              : `${status.tracksReady} of ${status.tracksTotal} chapters ready${status.minutesLeft ? ` · ${duration(status.minutesLeft)} left` : ""}. New chapters can be played as soon as they are ready.`}
          </p>
        </div>
      ) : null}
      {status.state === "paused" ? <p className="hint">Narration is paused part-way.</p> : null}
      {status.state === "failed" ? <p className="hint">Narration stopped part-way.</p> : null}
    </section>
  );
}
