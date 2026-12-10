import { checkPassword, createToken, hasPassword } from "@/lib/auth";

/** The mobile app trades the password for a token it then sends as `Authorization: Bearer`. */
export async function POST(request: Request) {
  if (!hasPassword()) {
    return Response.json({ error: "Open Bookly in a browser first and create your password." }, { status: 409 });
  }
  const body = (await request.json().catch(() => ({}))) as { password?: unknown };
  if (typeof body.password !== "string" || !checkPassword(body.password)) {
    await new Promise((resolve) => setTimeout(resolve, 600)); // slows down guessing
    return Response.json({ error: "That password is not correct." }, { status: 401 });
  }
  return Response.json({ token: createToken() });
}
