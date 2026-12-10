import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSetting, setSetting } from "./db";

const COOKIE = "bookly_session";
const SESSION_DAYS = 90;

export function hasPassword(): boolean {
  return Boolean(getSetting("password_hash"));
}

/** Also signs out every existing session. */
export function setPassword(password: string): void {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  setSetting("password_hash", `${salt.toString("hex")}:${hash.toString("hex")}`);
  setSetting("session_secret", crypto.randomBytes(32).toString("hex"));
}

export function checkPassword(password: string): boolean {
  const stored = getSetting("password_hash");
  if (!stored) return false;
  const [saltHex, hashHex] = stored.split(":");
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function sign(expires: string): string {
  const secret = getSetting("session_secret") ?? "";
  return crypto.createHmac("sha256", secret).update(expires).digest("hex");
}

/** A signed token that proves the holder knew the password. Also what the session cookie holds. */
export function createToken(): string {
  const expires = String(Date.now() + SESSION_DAYS * 86_400_000);
  return `${expires}.${sign(expires)}`;
}

function tokenValid(token: string | undefined | null): boolean {
  if (!token || !getSetting("session_secret")) return false;
  const [expires, signature] = token.split(".");
  if (!expires || !signature || Number(expires) < Date.now()) return false;
  const expected = Buffer.from(sign(expires), "hex");
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export async function startSession(): Promise<void> {
  // Secure only over HTTPS, so the app still signs in over plain HTTP on the home network.
  const https = (await headers()).get("x-forwarded-proto") === "https";
  (await cookies()).set(COOKIE, createToken(), {
    httpOnly: true,
    secure: https,
    // "lax", not "strict": the Google sign-in redirect must arrive with the session.
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

/**
 * True for the browser's session cookie, or for the mobile app's token sent as
 * `Authorization: Bearer`. `urlToken` covers audio players that cannot set headers.
 */
export async function isSignedIn(urlToken?: string | null): Promise<boolean> {
  if (tokenValid((await cookies()).get(COOKIE)?.value)) return true;
  const bearer = (await headers()).get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  return tokenValid(bearer) || tokenValid(urlToken);
}

/** For pages and server actions: send anyone who isn't signed in to the right screen. */
export async function requireUser(): Promise<void> {
  if (!hasPassword()) redirect("/setup");
  if (!(await isSignedIn())) redirect("/login");
}
