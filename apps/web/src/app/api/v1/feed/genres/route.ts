import { unauthorized } from "@/lib/api";
import { FEED_GENRES, likedGenres } from "@/lib/feed";

/** The genres the feed can be narrowed to, and the (up to three) this reader likes most. */
export async function GET() {
  const denied = await unauthorized();
  if (denied) return denied;
  return Response.json({ genres: FEED_GENRES, liked: likedGenres() });
}
