import { attachText } from "@/lib/studio";
import { body, bookIdOf, sourceOf, studioJson } from "../respond";

/** Keep a free edition or an Internet Archive copy as the book's text, without narrating it. */
export async function POST(request: Request) {
  const data = await body(request);
  return studioJson(async () => {
    const source = sourceOf(data.source);
    if (source.kind === "existing") throw new Error("That text is already the book’s.");
    return { ok: true, source: await attachText(bookIdOf(data.bookId), source) };
  });
}
