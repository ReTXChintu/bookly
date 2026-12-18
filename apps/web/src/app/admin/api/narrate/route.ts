import { DEFAULT_VOICE, isVoice } from "@/lib/audio";
import { startNarration } from "@/lib/studio";
import { body, bookIdOf, sourceOf, studioJson } from "../respond";

/** Fetch the chosen text and queue the book: `{ bookId, source, voice, place: "next" | "end" }`. Can take minutes for a large copy. */
export async function POST(request: Request) {
  const data = await body(request);
  return studioJson(() => {
    const voice = isVoice(data.voice) ? data.voice : DEFAULT_VOICE;
    const place = data.place === "next" || data.place === "end" ? data.place : undefined;
    return startNarration(bookIdOf(data.bookId), sourceOf(data.source), voice, place);
  });
}
