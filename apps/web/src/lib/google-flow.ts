import crypto from "node:crypto";
import { deleteSetting, getSetting, setSetting } from "./db";

/**
 * One Google round trip in progress. `mode` says what it is for:
 *   connect  from Admin, signed in with the password: links the account and Play Books
 *   signin   "Continue with Google" on the web sign-in page
 *   app      the same from the phone app, which gets its sign-in back through bookly://auth
 */
export type GoogleMode = "connect" | "signin" | "app";
type Pending = { state: string; mode: GoogleMode; expires: number };

const PENDING = "google_oauth_state";
const APP_CODE = "google_app_code";
const TEN_MINUTES = 10 * 60_000;

export function beginGoogle(mode: GoogleMode): string {
  const state = crypto.randomBytes(24).toString("hex");
  setSetting(PENDING, JSON.stringify({ state, mode, expires: Date.now() + TEN_MINUTES } satisfies Pending));
  return state;
}

/** The round trip `state` belongs to, used up by asking. Undefined if it is unknown or too old. */
export function takeGoogle(state: string | null): GoogleMode | undefined {
  const raw = getSetting(PENDING);
  deleteSetting(PENDING);
  if (!raw || !state) return undefined;
  try {
    const pending = JSON.parse(raw) as Pending;
    const same = pending.state.length === state.length && crypto.timingSafeEqual(Buffer.from(pending.state), Buffer.from(state));
    return same && pending.expires > Date.now() ? pending.mode : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The phone app's sign-in comes back through a bookly:// link, which another app could in theory
 * catch. So the link carries only a one-use code good for two minutes, exchanged for the sign-in
 * over HTTPS (POST /api/v1/auth/google).
 */
export function issueAppCode(): string {
  const code = crypto.randomBytes(24).toString("hex");
  setSetting(APP_CODE, JSON.stringify({ code, expires: Date.now() + 2 * 60_000 }));
  return code;
}

export function redeemAppCode(code: unknown): boolean {
  const raw = getSetting(APP_CODE);
  if (typeof code !== "string" || !raw) return false;
  deleteSetting(APP_CODE);
  const kept = JSON.parse(raw) as { code: string; expires: number };
  return kept.code.length === code.length && crypto.timingSafeEqual(Buffer.from(kept.code), Buffer.from(code)) && kept.expires > Date.now();
}
