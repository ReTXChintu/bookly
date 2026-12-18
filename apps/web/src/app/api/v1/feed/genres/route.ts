import { unauthorized } from "@/lib/api";
import { FEED_GENRES, likedGenres } from "@/lib/feed";
import { hiddenCount } from "@/lib/suggestions";

/** The genres the feed can be narrowed to, the (up to three) this reader likes most, and how many books thumbs down has hidden. */
export async function GET() {
  const denied = await unauthorized();
  if (denied) return denied;
  return Response.json({ genres: FEED_GENRES, liked: likedGenres(), hidden: hiddenCount() });
}
