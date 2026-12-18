import type { NextRequest } from "next/server";
import { unauthorized } from "@/lib/api";
import { feedChoice, feedPage } from "@/lib/feed";

/**
 * The endless "For you" feed, a page at a time: ?genre=for-you or one of the genres, ?cursor= from
 * the page before (left out for the first page), ?limit= (12 for the first page, 8 after).
 * `nextCursor` is never empty: the feed never ends. `divider` names a new part that starts here,
 * such as "Beyond Fantasy" or "Worth a second look".
 */
export async function GET(request: NextRequest) {
  const denied = await unauthorized();
  if (denied) return denied;
  const params = request.nextUrl.searchParams;
  const limit = Number(params.get("limit"));
  const page = await feedPage({
    choice: feedChoice(params.get("genre")),
    cursor: params.get("cursor"),
    limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
  });
  return Response.json(page);
}
