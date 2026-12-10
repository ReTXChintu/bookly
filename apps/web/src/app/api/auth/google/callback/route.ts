import { NextResponse, type NextRequest } from "next/server";
import { isSignedIn } from "@/lib/auth";
import { deleteSetting, getSetting } from "@/lib/db";
import { finishAuth } from "@/lib/play";

export async function GET(request: NextRequest) {
  if (!(await isSignedIn())) return NextResponse.redirect(new URL("/login", request.url));
  const back = (result: string) => NextResponse.redirect(new URL(`/admin?play=${result}`, request.url));

  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  if (!code) return back("denied");

  const expected = getSetting("google_oauth_state");
  deleteSetting("google_oauth_state");
  if (!expected || params.get("state") !== expected) return back("state");

  try {
    await finishAuth(request.nextUrl.origin, code);
  } catch {
    return back("failed");
  }
  return back("connected");
}
