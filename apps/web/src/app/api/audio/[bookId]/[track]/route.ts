import fs from "node:fs";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { trackFile } from "@/lib/audio";
import { isSignedIn } from "@/lib/auth";

/** Streams one audio track. Supports byte ranges, which players need in order to seek. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/audio/[bookId]/[track]">) {
  if (!(await isSignedIn(request.nextUrl.searchParams.get("token")))) return new Response("Sign in first", { status: 401 });
  const { bookId, track } = await ctx.params;
  let file: string | undefined;
  try {
    file = trackFile(bookId, Number(track));
  } catch {
    file = undefined; // malformed book id
  }
  if (!file || !fs.existsSync(file)) return new Response("No such track", { status: 404 });

  const size = fs.statSync(file).size;
  const headers: Record<string, string> = {
    "Content-Type": "audio/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=86400",
  };

  const range = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (!range || (!range[1] && !range[2])) {
    headers["Content-Length"] = String(size);
    return new Response(Readable.toWeb(fs.createReadStream(file)) as ReadableStream, { headers });
  }

  // "bytes=500-" is from 500 to the end; "bytes=-500" is the last 500 bytes.
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end || start >= size) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  headers["Content-Length"] = String(end - start + 1);
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream, { status: 206, headers });
}
