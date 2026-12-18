import Link from "next/link";
import { notFound } from "next/navigation";
import { PlayerLoader } from "@/components/PlayerLoader";
import { audioStatus, listTracks, startPoint, VOICES } from "@/lib/audio";
import { loadBook } from "@/lib/books";

export default async function ListenPage({ params, searchParams }: PageProps<"/listen/[id]">) {
  const { id } = await params;
  const asked = Number((await searchParams).track);
  const book = await loadBook(decodeURIComponent(id));
  if (!book) notFound();
  const tracks = listTracks(book.id);
  const status = audioStatus(book.id);

  if (tracks.length === 0) {
    return (
      <div className="screen flex flex-1 flex-col items-center justify-center gap-5 px-4 py-16 text-center">
        <div className="flex flex-col gap-2">
          <h1 className="title-screen">No audio yet</h1>
          <p className="max-w-[46ch] text-[15px] leading-normal text-muted">
            {status.state === "running" || status.state === "queued"
              ? "The first chapter is still being narrated. Check back in a few minutes."
              : "Upload this book’s EPUB or PDF on its page to have it narrated."}
          </p>
        </div>
        <Link href={`/book/${book.id}`} className="inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-extrabold text-accent-contrast transition hover:brightness-110">Back to the book</Link>
      </div>
    );
  }

  const voice = VOICES.find((v) => v.id === status.model)?.label.split(" ")[0];
  const kokoro = status.model === "heart" || status.model === "emma";
  return (
    <PlayerLoader
      bookId={book.id}
      title={book.title}
      author={book.authors.join(", ")}
      coverUrl={book.coverUrl}
      voice={kokoro ? voice : undefined}
      tracks={tracks.map(({ index, title, seconds, hasText, version }) => ({ index, title, seconds, hasText, version }))}
      start={startPoint(book.id)}
      track={Number.isInteger(asked) && tracks.some((t) => t.index === asked) ? asked : undefined}
      notice={
        status.state === "running"
          ? `Still narrating: ${status.tracksReady} of ${status.tracksTotal} chapters ready. Reload to see new ones.`
          : undefined
      }
    />
  );
}
