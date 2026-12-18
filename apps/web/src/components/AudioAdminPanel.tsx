import Link from "next/link";
import { audioAction } from "@/app/actions";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Icon } from "@/components/Icon";
import { SubmitButton } from "@/components/SubmitButton";
import { hoursMinutes, plural } from "@/components/format";
import { DEFAULT_VOICE, VOICES, listTracks, startPoint, type AudioStatus } from "@/lib/audio";

const MESSAGES: Record<string, string> = {
  queued: "Upload received. It is in the queue on the Narration page.",
  missing: "Choose an EPUB file first.",
  "too-big": "That file is larger than 100 MB.",
  "not-epub": "That file is not an EPUB. PDFs are not supported yet.",
  failed: "The upload could not be saved.",
};

function duration(minutes: number): string {
  return minutes >= 90 ? `about ${Math.round(minutes / 60)} hours` : `about ${minutes} min`;
}

function VoiceSelect({ id, current }: { id: string; current?: string }) {
  return (
    <select id={id} name="model" defaultValue={current ?? DEFAULT_VOICE} className="field">
      {VOICES.map((voice) => (
        <option key={voice.id} value={voice.id}>{voice.label}</option>
      ))}
    </select>
  );
}

/** Admin's audiobook card for one book: narration progress, the EPUB upload, narrating again, cancelling and removing. */
export function AudioAdminPanel({ bookId, status, message }: { bookId: string; status: AudioStatus; message?: string }) {
  const busy = status.state === "queued" || status.state === "running";
  const canUpload = !busy;
  const tracks = listTracks(bookId);
  const total = tracks.reduce((sum, track) => sum + track.seconds, 0);
  const voice = VOICES.find((v) => v.id === status.model)?.label;

  // Where listening stopped, as a share of what has been narrated.
  const point = tracks.length ? startPoint(bookId) : undefined;
  const at = point ? tracks.find((track) => track.index === point.track) : undefined;
  const heard = at && point ? tracks.filter((t) => t.index < at.index).reduce((sum, t) => sum + t.seconds, 0) + Math.min(point.position, at.seconds) : 0;
  const heardPercent = total ? Math.round((heard / total) * 100) : 0;

  const ready =
    status.state === "done"
      ? "all chapters ready"
      : status.state === "none"
        ? "ready to play"
        : `${status.tracksReady} of ${status.tracksTotal} ready`;

  const uploadForm = (
    <form action={`/api/books/${bookId}/epub`} method="post" encType="multipart/form-data" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="epub" className="label">
          {status.state === "none" ? "Upload this book’s EPUB to have it narrated" : "Narrate again from another EPUB"}
        </label>
        <input id="epub" name="epub" type="file" accept=".epub,application/epub+zip" required className="field" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="model" className="label">Voice</label>
        <VoiceSelect id="model" current={status.model} />
      </div>
      <SubmitButton className="btn btn-lg btn-primary self-start" pendingLabel="Uploading…">
        <Icon name="mic" size={18} />
        Start narration
      </SubmitButton>
      <p className="hint">
        About half an hour per book with Heart or Emma. <Link href="/admin/narration#voices" className="link">Hear the voices</Link>. Copy-protected
        (DRM) files cannot be read.
      </p>
    </form>
  );

  return (
    <section id="audiobook" className="panel flex scroll-mt-4 flex-col gap-4">
      <h2 className="title-card">Audiobook</h2>
      {message && MESSAGES[message] ? (
        <p className={`notice ${message === "queued" ? "" : "notice-danger"}`} role="status">{MESSAGES[message]}</p>
      ) : null}

      {status.state !== "none" || tracks.length > 0 ? (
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
      ) : null}

      {status.tracksReady > 0 ? (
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
            <span className="font-semibold">Narration</span>
            <span className="text-muted tabular-nums">{status.percent}%</span>
          </div>
          <div className="bar" role="progressbar" aria-valuenow={status.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Narration progress">
            <div style={{ width: `${status.percent}%` }} />
          </div>
          <p className="hint">
            {status.state === "queued"
              ? status.fromLaptop
                ? "Waiting for your laptop: run pnpm narrate in the Bookly folder there."
                : "Waiting to start."
              : `Narrating: ${status.percent}% · ${status.tracksReady} of ${status.tracksTotal} chapters ready${
                  status.minutesLeft ? ` · ${duration(status.minutesLeft)} left` : ""
                }`}
          </p>
        </div>
      ) : null}

      {status.state === "failed" ? (
        <p className="notice notice-danger" role="alert">Narration stopped: {status.error ?? "unknown error"}</p>
      ) : null}
      {status.state === "cancelled" ? <p className="hint">Narration was cancelled.</p> : null}

      {canUpload && status.state !== "none" ? (
        <details className="group border-t border-border pt-1">
          <summary className="link flex min-h-11 list-none items-center gap-1.5 text-sm [&::-webkit-details-marker]:hidden">
            Narrate again in another voice
            <Icon name="down" size={16} className="transition group-open:rotate-180" />
          </summary>
          <div className="flex flex-col gap-5 pt-2 pb-1">
            {status.hasEpub ? (
              <form action={audioAction} className="flex flex-col gap-3">
                <input type="hidden" name="bookId" value={bookId} />
                <input type="hidden" name="intent" value="renarrate" />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="voice-again" className="label">Voice</label>
                  <VoiceSelect id="voice-again" current={status.model} />
                </div>
                <SubmitButton className="btn btn-lg btn-inset self-start" pendingLabel="Starting…">Narrate again</SubmitButton>
                <p className="hint">Uses the EPUB already uploaded. The current audio is replaced.</p>
              </form>
            ) : null}
            {uploadForm}
          </div>
        </details>
      ) : null}
      {canUpload && status.state === "none" ? uploadForm : null}

      {status.state !== "none" ? (
        <form action={audioAction} className="flex">
          <input type="hidden" name="bookId" value={bookId} />
          <input type="hidden" name="intent" value={busy ? "cancel" : "delete"} />
          <SubmitButton className={`btn ${busy ? "btn-inset" : "btn-danger"}`} pendingLabel="Working…">
            {busy ? null : <Icon name="trash" size={18} />}
            {busy ? "Cancel narration" : "Remove audio"}
          </SubmitButton>
        </form>
      ) : null}
    </section>
  );
}
