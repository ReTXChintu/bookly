import type { NextRequest } from "next/server";
import { isSignedIn } from "@/lib/auth";
import { getVolume } from "@/lib/manga";

/** A volume's page list: how many pages, each one's size when known, the reading direction and the saved page. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/manga/[bookId]">) {
  if (!(await isSignedIn(request.nextUrl.searchParams.get("token")))) return Response.json({ error: "Sign in first." }, { status: 401 });
  const { bookId } = await ctx.params;
  const volume = getVolume(bookId);
  if (!volume) return Response.json({ error: "This book has no manga or comic volume." }, { status: 404 });
  return Response.json({
    format: volume.format,
    pages: volume.pages.length,
    sizes: volume.pages.map((page) => [page.w, page.h]),
    direction: volume.direction,
    page: volume.page,
    version: volume.version,
  });
}
