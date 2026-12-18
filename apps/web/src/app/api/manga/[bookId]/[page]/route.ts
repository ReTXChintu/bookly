import type { NextRequest } from "next/server";
import { isSignedIn } from "@/lib/auth";
import { readPage } from "@/lib/manga";

/**
 * One page of a book's manga or comic volume, numbered from 1, read straight out of the archive.
 * `?token=` is accepted for the phone's image loader, which cannot send headers. The page list is
 * fixed at upload, so a page never changes for a given `?v=`: browsers may keep it for a year.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/manga/[bookId]/[page]">) {
  if (!(await isSignedIn(request.nextUrl.searchParams.get("token")))) return new Response("Sign in first", { status: 401 });
  const { bookId, page } = await ctx.params;
  const number = /^\d{1,5}$/.test(page) ? Number(page) : NaN;
  let found: Awaited<ReturnType<typeof readPage>>;
  try {
    found = await readPage(bookId, number);
  } catch {
    found = undefined; // a malformed book id, or an archive that can no longer be read
  }
  if (!found) return new Response("No such page", { status: 404 });
  const etag = `"${found.version}-${number}"`;
  const headers = {
    "Content-Type": found.mime,
    "Content-Length": String(found.bytes.length),
    "Cache-Control": "private, max-age=31536000, immutable",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
  };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": headers["Cache-Control"] } });
  return new Response(new Uint8Array(found.bytes), { headers });
}
