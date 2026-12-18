import { NextResponse, type NextRequest } from "next/server";
import { isSignedIn } from "@/lib/auth";
import { beginGoogle, type GoogleMode } from "@/lib/google-flow";
import { here, publicOrigin } from "@/lib/origin";
import { authUrl, googleSignInReady, playConfigured } from "@/lib/play";

/**
 * Starts a Google round trip.
 *   ?mode=connect (default)  from Admin, signed in: link the account and Play Books
 *   ?mode=signin             web sign-in page
 *   ?mode=app                the phone app (opened in a browser tab, ends at bookly://auth)
 */
export async function GET(request: NextRequest) {
  const asked = request.nextUrl.searchParams.get("mode");
  const mode: GoogleMode = asked === "signin" || asked === "app" ? asked : "connect";

  if (mode === "connect") {
    if (!(await isSignedIn())) return NextResponse.redirect(here(request, "/login"));
    if (!playConfigured()) return NextResponse.redirect(here(request, "/admin/settings"));
  } else if (!googleSignInReady()) {
    return mode === "app"
      ? NextResponse.redirect("bookly://auth?error=not-set-up")
      : NextResponse.redirect(here(request, "/login?google=not-set-up"));
  }

  const state = beginGoogle(mode);
  return NextResponse.redirect(authUrl(publicOrigin(request), state, mode === "connect" ? "consent" : "select_account"));
}
