import type { NextRequest } from "next/server";
import { bookDetail } from "@/lib/studio";
import { bookIdOf, studioJson } from "../respond";

/** One book's audio, text and manga, for the Library drawer. */
export async function GET(request: NextRequest) {
  return studioJson(async () => {
    const detail = await bookDetail(bookIdOf(request.nextUrl.searchParams.get("id")));
    if (!detail) throw new Error("That book could not be found.");
    return detail;
  });
}
