import { NextResponse, type NextRequest } from "next/server";
import { isSignedIn, startSession } from "@/lib/auth";
import { issueAppCode, takeGoogle, type GoogleMode } from "@/lib/google-flow";
import { here, publicOrigin } from "@/lib/origin";
import { acceptGoogleSignIn, exchangeCode, linkGoogle } from "@/lib/play";

/** Where Google sends the browser back to, for all three kinds of round trip (see ../start). */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = takeGoogle(params.get("state"));

  const fail = (reason: string, as: GoogleMode | undefined = mode) =>
    as === "app"
      ? NextResponse.redirect(`bookly://auth?error=${reason}`)
      : as === "connect"
        ? NextResponse.redirect(here(request, `/admin/settings?play=${reason}`))
        : NextResponse.redirect(here(request, `/login?google=${reason}`));

  if (!mode) return fail("state", "signin");
  const code = params.get("code");
  if (!code) return fail("denied");

  let grant;
  try {
    grant = await exchangeCode(publicOrigin(request), code);
  } catch {
    return fail("failed");
  }

  if (mode === "connect") {
    if (!(await isSignedIn())) return NextResponse.redirect(here(request, "/login"));
    return NextResponse.redirect(here(request, `/admin/settings?play=${linkGoogle(grant)}`));
  }

  if (!acceptGoogleSignIn(grant)) return fail("other-account");
  if (mode === "app") return NextResponse.redirect(`bookly://auth?code=${issueAppCode()}`);
  await startSession();
  return NextResponse.redirect(here(request, "/"));
}
