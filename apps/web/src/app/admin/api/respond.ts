import { isSignedIn } from "@/lib/auth";
import type { SourceChoice } from "@/lib/studio-shared";

/** The studio's JSON endpoints: signed-in only, never cached, errors as `{ ok: false, error }`. */
export async function studioJson(work: () => Promise<unknown> | unknown): Promise<Response> {
  if (!(await isSignedIn())) return Response.json({ ok: false, error: "Sign in again." }, { status: 401 });
  try {
    return Response.json(await work(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message.split("\n")[0] : "That did not work.";
    return Response.json({ ok: false, error: message }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}

export async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const data = (await request.json()) as unknown;
    return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const str = (value: unknown) => (typeof value === "string" ? value : "");

/** Book ids are `g_…` or `ol_…`: nothing else reaches the libraries. */
export function bookIdOf(value: unknown): string {
  const id = str(value);
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error("Unexpected book.");
  return id;
}

/** Where the text comes from, as the studio sends it. */
export function sourceOf(value: unknown): SourceChoice {
  const source = (value ?? {}) as Record<string, unknown>;
  if (source.kind === "existing" || source.kind === "free") return { kind: source.kind };
  if (source.kind === "archive" && /^[A-Za-z0-9._-]{1,200}$/.test(str(source.itemId))) return { kind: "archive", itemId: str(source.itemId) };
  throw new Error("Choose where the text comes from.");
}
