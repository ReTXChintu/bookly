import type { Book } from "../types";
import { plain } from "./apple-books";

/**
 * Reddit threads that talk about a book, from the book subreddits, with a few of
 * their top comments. Reddit refuses requests without OAuth from servers
 * ("blocked by network security"), so this uses application-only OAuth with the
 * client id and secret of the owner's own "script" app (reddit.com/prefs/apps).
 * Five requests a book, kept for a week with the rest; Reddit's free tier allows 100 a minute.
 */
const UA = "Bookly/0.1 (personal book app)";
const SUBREDDITS = ["books", "suggestmeabook", "Fantasy", "printSF", "literature", "booksuggestions", "bookclub"];
const MAX_THREADS = 5;
const WITH_COMMENTS = 3;

export type RedditQuote = { author: string; text: string; score: number };
export type RedditThread = { subreddit: string; title: string; url: string; score: number; comments: number; date: string; quotes: RedditQuote[] };

export type RedditPost = {
  id?: string;
  title?: string;
  subreddit?: string;
  selftext?: string;
  score?: number;
  num_comments?: number;
  created_utc?: number;
  permalink?: string;
  over_18?: boolean;
  removed_by_category?: string | null;
};
export type RedditComment = { author?: string; body?: string; score?: number; stickied?: boolean; distinguished?: string | null };
type Listing<T> = { data?: { children?: { kind?: string; data?: T }[] } };

let token: { value: string; expires: number; owner: string } | undefined;

async function accessToken(clientId: string, secret: string): Promise<string> {
  const owner = `${clientId}:${secret}`;
  if (token && token.owner === owner && token.expires > Date.now() + 60_000) return token.value;
  const response = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(owner).toString("base64")}`, "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Reddit refused the app (${response.status})`);
  const body = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("Reddit gave no token");
  token = { value: body.access_token, expires: Date.now() + (body.expires_in ?? 3600) * 1000, owner };
  return token.value;
}

async function getJson<T>(path: string, bearer: string): Promise<T> {
  const response = await fetch(`https://oauth.reddit.com${path}`, {
    headers: { Authorization: `Bearer ${bearer}`, "User-Agent": UA },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401) token = undefined; // expired or revoked: ask for a new one next time
  if (!response.ok) throw new Error(`Reddit answered ${response.status}`);
  return (await response.json()) as T;
}

/** Running text as lower-case words without accents or punctuation, for finding a title in it. */
const words = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
/** The title as whole words in a longer text ("project hail mary" in "just finished project hail mary"). */
const mentions = (text: string, title: string) => ` ${text} `.includes(` ${title} `);
/** Requests for other books ("Books like Dune?") are about other books. */
const ASKING_FOR_OTHERS = /\b(books?|novels?|something|anything|series|reads?|recs?|recommendations?)\s+(like|similar to)\b|\bif (you|i) (liked|loved|enjoyed)\b|\bafter reading\b/i;

/** The threads that are about this book, the most talked-about first. */
export function pickThreads(book: Pick<Book, "title" | "authors">, posts: RedditPost[]): RedditPost[] {
  const title = plain(book.title);
  const author = book.authors[0] ? (plain(book.authors[0]).split(" ").pop() ?? "") : "";
  // A short or one-word title ("Dune", "It") also names other things: then the author must be named too.
  const distinctive = title.split(" ").length >= 2 && title.length >= 10;
  const seen = new Set<string>();
  return posts
    .filter((post) => {
      if (!post.id || !post.title || !post.permalink || post.over_18 || post.removed_by_category || seen.has(post.id)) return false;
      seen.add(post.id);
      const heading = words(post.title);
      const body = words((post.selftext ?? "").slice(0, 3000));
      if (!mentions(heading, title) || ASKING_FOR_OTHERS.test(post.title)) return false;
      if ((post.num_comments ?? 0) < 3) return false;
      return distinctive || (author !== "" && (mentions(heading, author) || mentions(body, author)));
    })
    .sort((a, b) => (b.score ?? 0) + 2 * (b.num_comments ?? 0) - ((a.score ?? 0) + 2 * (a.num_comments ?? 0)))
    .slice(0, MAX_THREADS);
}

/** Reddit markdown as a plain, short quote; spoilers stay hidden. */
export function quoteText(body: string): string {
  const text = body
    .replace(/>![\s\S]*?!</g, "[spoiler]")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(>|#+|[-*+]\s)\s*/gm, "")
    .replace(/(\*\*|__|~~|\^|`)/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x200B;/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 320 ? `${text.slice(0, 320).replace(/\s+\S*$/, "")}…` : text;
}

/** The comments worth quoting: written by people, long enough to say something, best first. */
export function pickQuotes(comments: RedditComment[]): RedditQuote[] {
  return comments
    .filter((c) => c.body && c.author && c.author !== "[deleted]" && c.author !== "AutoModerator" && !c.stickied && !c.distinguished && !/^\[(deleted|removed)\]$/.test(c.body.trim()))
    .map((c) => ({ author: c.author!, text: quoteText(c.body!), score: c.score ?? 0 }))
    .filter((q) => q.text.length >= 40)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
}

export function toThread(post: RedditPost, quotes: RedditQuote[]): RedditThread {
  return {
    subreddit: post.subreddit ?? "",
    title: post.title!.trim(),
    url: `https://www.reddit.com${post.permalink}`,
    score: post.score ?? 0,
    comments: post.num_comments ?? 0,
    date: new Date((post.created_utc ?? 0) * 1000).toISOString(),
    quotes,
  };
}

export async function findOnReddit(book: Book, clientId: string, secret: string): Promise<RedditThread[]> {
  const bearer = await accessToken(clientId, secret);
  const title = book.title.split(/[:(]/)[0].trim().replace(/"/g, "");
  const query = new URLSearchParams({ q: `"${title}"`, restrict_sr: "1", sort: "relevance", t: "all", limit: "50", type: "link", raw_json: "1" });
  const listing = await getJson<Listing<RedditPost>>(`/r/${SUBREDDITS.join("+")}/search?${query}`, bearer);
  const posts = (listing.data?.children ?? []).flatMap((child) => (child.kind === "t3" && child.data ? [child.data] : []));
  const threads = pickThreads(book, posts);
  return Promise.all(
    threads.map(async (post, i) => {
      if (i >= WITH_COMMENTS) return toThread(post, []);
      // A thread's comments failing to load still leaves the thread worth showing.
      const answer = await getJson<[unknown, Listing<RedditComment>]>(`/comments/${post.id}?sort=top&limit=10&depth=1&raw_json=1`, bearer).catch(() => undefined);
      const comments = (answer?.[1]?.data?.children ?? []).flatMap((child) => (child.kind === "t1" && child.data ? [child.data] : []));
      return toThread(post, pickQuotes(comments));
    }),
  );
}
