import { createToken } from "@/lib/auth";
import { redeemAppCode } from "@/lib/google-flow";

/** The phone app trades the one-use code from bookly://auth?code=... for its sign-in token. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { code?: unknown };
  if (!redeemAppCode(body.code)) return Response.json({ error: "That Google sign-in has expired. Try again." }, { status: 401 });
  return Response.json({ token: createToken() });
}
