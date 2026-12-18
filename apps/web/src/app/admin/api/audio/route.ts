import { removeAudio } from "@/lib/audio";
import { body, bookIdOf, studioJson } from "../respond";

/** Remove a book's narrated audio; its EPUB stays, so it can be narrated again. */
export async function POST(request: Request) {
  const data = await body(request);
  return studioJson(async () => {
    if (data.op !== "remove") throw new Error("Unknown action.");
    await removeAudio(bookIdOf(data.bookId));
    return { ok: true };
  });
}
