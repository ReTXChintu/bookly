import { db } from "./db";

/** A saved book's cover picture, without loading the rest of it. */
export function loadBookCover(bookId: string): string | undefined {
  const row = db().prepare("SELECT cover_url AS coverUrl FROM books WHERE id = ?").get(bookId) as { coverUrl: string | null } | undefined;
  return row?.coverUrl ?? undefined;
}

/** A book description as plain text: the catalogues send some with HTML tags in them. */
export function plainText(text: string | undefined): string | undefined {
  const plain = text?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return plain || undefined;
}

/** The first sentence or so of a description, for a teaser line. */
export function teaser(description: string | undefined, max = 180): string | undefined {
  const plain = plainText(description);
  if (!plain) return undefined;
  const sentence = plain.match(/^.{40,}?[.!?](?=\s|$)/)?.[0] ?? plain;
  return sentence.length > max ? `${sentence.slice(0, max).replace(/\s+\S*$/, "")}…` : sentence;
}
