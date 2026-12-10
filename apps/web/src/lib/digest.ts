import Anthropic from "@anthropic-ai/sdk";
import { db, getSetting } from "./db";
import type { Book, Digest } from "./types";

const MODEL = "claude-opus-5-5";
const MAX_RESUMES = 5;

export function claudeConfigured(): boolean {
  return Boolean(getSetting("anthropic_api_key") || process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export function getDigest(bookId: string): Digest | undefined {
  const row = db().prepare("SELECT body, model, created_at FROM digests WHERE book_id = ?").get(bookId) as
    | { body: string; model: string; created_at: string }
    | undefined;
  return row ? { ...JSON.parse(row.body), model: row.model, createdAt: row.created_at } : undefined;
}

function prompt(book: Book): string {
  const by = book.authors.length ? ` by ${book.authors.join(", ")}` : "";
  const year = book.published ? ` (published ${book.published.slice(0, 4)})` : "";
  return `Find out what readers and critics think of the book "${book.title}"${by}${year}.

Search the web for professional reviews and for reader opinion (review sites, book blogs, discussion forums). Read enough to see where opinions agree and where they split.

Then reply with only a JSON object, no other text, in this shape:
{
  "summary": "3-4 sentences on how the book was received overall",
  "praise": ["3-5 short points readers and critics liked"],
  "complaints": ["2-5 short points they criticised"],
  "bestFor": "one sentence on who will enjoy it and who should skip it",
  "sources": [{"title": "page title", "url": "https://..."}]
}

Write everything in your own words; do not quote reviews. List in "sources" only pages you actually read for this. If you cannot find enough about this exact book, say so in "summary" and leave the lists empty.`;
}

type Parsed = Omit<Digest, "model" | "createdAt">;

function parse(text: string): Parsed {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Claude's reply was not in the expected format. Try again.");
  const raw = JSON.parse(text.slice(start, end + 1)) as Partial<Parsed>;
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
  return {
    summary: typeof raw.summary === "string" ? raw.summary : "",
    praise: strings(raw.praise),
    complaints: strings(raw.complaints),
    bestFor: typeof raw.bestFor === "string" ? raw.bestFor : "",
    sources: (Array.isArray(raw.sources) ? raw.sources : []).filter(
      (s): s is { title: string; url: string } =>
        typeof s?.title === "string" && typeof s?.url === "string" && /^https?:\/\//.test(s.url),
    ),
  };
}

export async function generateDigest(book: Book): Promise<Digest> {
  const apiKey = getSetting("anthropic_api_key");
  const client = new Anthropic(apiKey ? { apiKey } : {});

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt(book) }];
  let response: Anthropic.Beta.BetaMessage;
  for (let resumes = 0; ; resumes++) {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // If the model declines a request, the API retries it on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 6 }],
      messages,
    });
    // A long web-search turn can pause; sending it back lets the server continue it.
    if (response.stop_reason !== "pause_turn" || resumes >= MAX_RESUMES) break;
    messages.push({ role: "assistant", content: response.content });
  }
  if (response.stop_reason === "refusal") throw new Error("Claude declined to summarise reviews for this book.");
  if (response.stop_reason === "pause_turn") throw new Error("The review search took too long. Try again.");

  const text = response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
  const digest: Digest = { ...parse(text), model: response.model, createdAt: new Date().toISOString() };

  const { model, createdAt, ...body } = digest;
  db()
    .prepare(
      `INSERT INTO digests (book_id, body, model, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(book_id) DO UPDATE SET body = excluded.body, model = excluded.model, created_at = excluded.created_at`,
    )
    .run(book.id, JSON.stringify(body), model, createdAt);
  return digest;
}

/** A message fit to show in the UI for whatever went wrong. */
export function digestErrorMessage(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return "The Claude API key was rejected. Check it in Admin.";
  if (error instanceof Anthropic.RateLimitError) return "Claude is rate-limiting requests. Try again in a minute.";
  if (error instanceof Anthropic.APIError) return `Claude returned an error (${error.status ?? "network"}).`;
  return error instanceof Error ? error.message : "Something went wrong.";
}
