import type { NextRequest } from "next/server";
import { textOptions } from "@/lib/studio";
import { bookIdOf, studioJson } from "../respond";

/** Where a book's text can come from: the EPUB kept here, a free edition, Internet Archive copies. Looks them up the first time. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  return studioJson(() => textOptions(bookIdOf(params.get("id")), params.get("refresh") === "1"));
}
