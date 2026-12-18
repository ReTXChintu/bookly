import { getVolume, isDirection, setMangaDirection } from "@/lib/manga";
import { body, bookIdOf, studioJson } from "../respond";

/** Change the reading direction of a book's manga volume. */
export async function POST(request: Request) {
  const data = await body(request);
  return studioJson(() => {
    const id = bookIdOf(data.bookId);
    if (!isDirection(data.direction)) throw new Error("Choose right to left or left to right.");
    if (!getVolume(id)) throw new Error("This book has no manga pages yet.");
    setMangaDirection(id, data.direction);
    return { ok: true };
  });
}
