import { unauthorized } from "@/lib/api";
import { audioStatus } from "@/lib/audio";
import { listShelf } from "@/lib/books";

export async function GET() {
  const denied = await unauthorized();
  if (denied) return denied;
  const books = listShelf().map((book) => {
    const audio = audioStatus(book.id);
    return { ...book, audio: { state: audio.state, tracksReady: audio.tracksReady } };
  });
  return Response.json({ books });
}
