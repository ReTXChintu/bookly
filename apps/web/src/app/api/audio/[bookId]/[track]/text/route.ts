import fs from "node:fs";
import type { NextRequest } from "next/server";
import { trackTextFile } from "@/lib/audio";
import { isSignedIn } from "@/lib/auth";

/**
 * The text of one track with the time each sentence and word is spoken, as
 * written by services/tts/job.py. The players show it while the audio plays.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/audio/[bookId]/[track]/text">) {
  if (!(await isSignedIn(request.nextUrl.searchParams.get("token")))) return new Response("Sign in first", { status: 401 });
  const { bookId, track } = await ctx.params;
  let file: string | undefined;
  try {
    file = trackTextFile(bookId, Number(track));
  } catch {
    file = undefined; // malformed book id
  }
  if (!file || !fs.existsSync(file)) return new Response("No text for this track", { status: 404 });
  return new Response(fs.readFileSync(file), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, max-age=86400" },
  });
}
