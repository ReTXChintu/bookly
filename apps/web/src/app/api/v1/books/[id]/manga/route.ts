import { unauthorized } from "@/lib/api";
import { isDirection, saveMangaPage } from "@/lib/manga";

/** Saves the page the reader is on, and the reading direction. Used by the web reader and the mobile app. */
export async function PUT(request: Request, ctx: RouteContext<"/api/v1/books/[id]/manga">) {
  const denied = await unauthorized();
  if (denied) return denied;
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as { page?: unknown; direction?: unknown };
  if (typeof body.page !== "number" || !Number.isFinite(body.page)) {
    return Response.json({ error: "Send the page number, from 1." }, { status: 400 });
  }
  const saved = saveMangaPage(id, body.page, isDirection(body.direction) ? body.direction : undefined);
  if (!saved) return Response.json({ error: "This book has no manga or comic volume." }, { status: 404 });
  return Response.json({ ok: true, page: saved.page, pages: saved.pages.length, direction: saved.direction });
}
