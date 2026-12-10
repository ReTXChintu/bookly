import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { isSignedIn } from "@/lib/auth";
import { setSetting } from "@/lib/db";
import { authUrl, playConfigured } from "@/lib/play";

export async function GET(request: NextRequest) {
  if (!(await isSignedIn())) return NextResponse.redirect(new URL("/login", request.url));
  if (!playConfigured()) return NextResponse.redirect(new URL("/admin", request.url));

  // Checked again in the callback, so only a sign-in started here can finish here.
  const state = crypto.randomBytes(24).toString("hex");
  setSetting("google_oauth_state", state);
  return NextResponse.redirect(authUrl(request.nextUrl.origin, state));
}
