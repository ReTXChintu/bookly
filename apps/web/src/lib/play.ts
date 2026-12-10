import { db, deleteSetting, getSetting, setSetting } from "./db";
import { getShelfEntry, saveBook, setProgress } from "./books";
import { bookFromGoogle, type GoogleReadingPosition, type GoogleVolume } from "./sources/google-books";
import type { ShelfStatus } from "./types";

const API = "https://www.googleapis.com/books/v1";
// Who the Google account is (to sign in with it), and its Play Books library and reading positions.
const SCOPE = "openid email https://www.googleapis.com/auth/books";

// Google's fixed bookshelf ids.
const SHELF = { purchased: 1, toRead: 2, readingNow: 3, haveRead: 4, myEbooks: 7 };

// --- connection ------------------------------------------------------------

export function playConfigured(): boolean {
  return Boolean(getSetting("google_client_id") && getSetting("google_client_secret"));
}

export function playConnected(): boolean {
  return Boolean(getSetting("google_refresh_token"));
}

/**
 * The one Google account allowed to sign in. It is set by connecting from Admin, which needs the
 * password first, so nobody who merely finds the address can claim the app with their own account.
 */
export type GoogleOwner = { sub: string; email?: string };

export function googleOwner(): GoogleOwner | undefined {
  const sub = getSetting("google_owner_sub");
  return sub ? { sub, email: getSetting("google_owner_email") ?? undefined } : undefined;
}

/** Google sign-in is offered once a client is set up and an account has been connected. */
export function googleSignInReady(): boolean {
  return playConfigured() && Boolean(googleOwner());
}

export function redirectUri(origin: string): string {
  return `${origin}/api/auth/google/callback`;
}

/**
 * `consent` makes Google hand out a refresh token, which the Play Books sync needs and which Google
 * only gives on a consent screen. Signing in afterwards just asks which account.
 */
export function authUrl(origin: string, state: string, prompt: "consent" | "select_account" = "consent"): string {
  const owner = googleOwner();
  const params = new URLSearchParams({
    client_id: getSetting("google_client_id") ?? "",
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: prompt === "select_account" && !playConnected() ? "consent" : prompt,
    state,
    ...(owner?.email ? { login_hint: owner.email } : {}),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; id_token?: string; error_description?: string };

/** Asks Google's token endpoint; stores nothing. */
async function requestToken(fields: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: getSetting("google_client_id") ?? "",
      client_secret: getSetting("google_client_secret") ?? "",
      ...fields,
    }),
  });
  const data = (await res.json()) as TokenResponse;
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description ?? `Google sign-in failed (${res.status})`);
  }
  return data;
}

function keepTokens(data: TokenResponse): void {
  setSetting("google_access_token", data.access_token!);
  setSetting("google_access_expires", String(Date.now() + (data.expires_in ?? 3600) * 1000));
  if (data.refresh_token) setSetting("google_refresh_token", data.refresh_token);
}

export type GoogleGrant = { identity: GoogleOwner; tokens: TokenResponse };

/**
 * Turns the code Google sent back into tokens and says whose account it is. Keeps nothing yet:
 * the caller first checks the account is the right one.
 */
export async function exchangeCode(origin: string, code: string): Promise<GoogleGrant> {
  const tokens = await requestToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) });
  // The ID token came straight from Google's token endpoint over HTTPS, so its contents can be read as they are.
  const claims = JSON.parse(Buffer.from(tokens.id_token?.split(".")[1] ?? "", "base64url").toString("utf8") || "{}") as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
  };
  if (!claims.sub) throw new Error("Google did not say which account signed in.");
  return { identity: { sub: claims.sub, email: claims.email_verified === false ? undefined : claims.email }, tokens };
}

/** Connecting from Admin: link this Google account for sign-in and keep its Play Books access. */
export function linkGoogle(grant: GoogleGrant): "connected" | "other-account" | "no-refresh" {
  const owner = googleOwner();
  if (owner && owner.sub !== grant.identity.sub) return "other-account";
  if (!grant.tokens.refresh_token && !playConnected()) return "no-refresh";
  keepTokens(grant.tokens);
  setSetting("google_owner_sub", grant.identity.sub);
  if (grant.identity.email) setSetting("google_owner_email", grant.identity.email);
  return "connected";
}

/** Signing in: only the linked account. Its fresh tokens are kept, so Play Books stays connected. */
export function acceptGoogleSignIn(grant: GoogleGrant): boolean {
  const owner = googleOwner();
  if (!owner || owner.sub !== grant.identity.sub) return false;
  keepTokens(grant.tokens);
  return true;
}

/** Disconnecting also turns Google sign-in off; the password still works. */
export function disconnectPlay(): void {
  for (const key of ["google_refresh_token", "google_access_token", "google_access_expires", "google_owner_sub", "google_owner_email"]) {
    deleteSetting(key);
  }
}

async function accessToken(): Promise<string> {
  const token = getSetting("google_access_token");
  if (token && Number(getSetting("google_access_expires") ?? 0) > Date.now() + 60_000) return token;
  const refreshToken = getSetting("google_refresh_token");
  if (!refreshToken) throw new Error("Google Play Books is not connected.");
  const data = await requestToken({ grant_type: "refresh_token", refresh_token: refreshToken });
  keepTokens(data);
  return data.access_token!;
}

/** Returns undefined for 404, which Google uses for "no such shelf" and "never opened". */
async function call<T>(path: string, method: "GET" | "POST" = "GET"): Promise<T | undefined> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}` },
    cache: "no-store",
  });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`Google Play Books request failed (${res.status})`);
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}

// --- reading position <-> progress -------------------------------------------

/**
 * Google stores a position as an opaque string such as "GBS.PA57.w.0.0.0" (page 57).
 * It exposes no percentage, so progress is the page over the book's page count.
 */
function parsePosition(position: GoogleReadingPosition): { kind: string; page: number } | undefined {
  const raw = position.gbTextPosition ?? position.gbImagePosition;
  const match = raw?.match(/^GBS\.([A-Z]{2})(\d+)/);
  return match ? { kind: match[1], page: Number(match[2]) } : undefined;
}

export function progressFromPosition(position: GoogleReadingPosition, pageCount?: number): number | undefined {
  const parsed = parsePosition(position);
  if (!parsed || !pageCount) return undefined;
  // PA and PT are numbered body pages; other kinds are covers and front matter.
  if (parsed.kind !== "PA" && parsed.kind !== "PT") return 0;
  return Math.min(1, parsed.page / pageCount);
}

function positionFromProgress(progress: number, pageCount: number, lastPosition?: string): string {
  const kind = lastPosition?.match(/^GBS\.(PA|PT)/)?.[1] ?? "PA";
  return `GBS.${kind}${Math.max(1, Math.round(progress * pageCount))}`;
}

// --- sync ------------------------------------------------------------------

async function shelfVolumes(shelf: number): Promise<GoogleVolume[]> {
  const volumes: GoogleVolume[] = [];
  for (let start = 0; ; start += 40) {
    const page = await call<{ items?: GoogleVolume[] }>(
      `/mylibrary/bookshelves/${shelf}/volumes?maxResults=40&startIndex=${start}&projection=full`,
    );
    volumes.push(...(page?.items ?? []));
    if ((page?.items?.length ?? 0) < 40) return volumes;
  }
}

export type SyncSummary = {
  books: number;
  added: number;
  pulled: number;
  pushed: number;
  pushFailed: number;
  /** Books whose Google position could not be turned into a percentage. */
  unreadable: number;
};

export async function syncPlay(): Promise<SyncSummary> {
  const summary: SyncSummary = { books: 0, added: 0, pulled: 0, pushed: 0, pushFailed: 0, unreadable: 0 };
  try {
    const [myEbooks, purchased, toRead, readingNow, haveRead] = await Promise.all(
      [SHELF.myEbooks, SHELF.purchased, SHELF.toRead, SHELF.readingNow, SHELF.haveRead].map(shelfVolumes),
    );

    const volumes = new Map<string, GoogleVolume>();
    const owned = new Set<string>();
    const status = new Map<string, ShelfStatus>();
    for (const v of [...myEbooks, ...purchased]) {
      volumes.set(v.id, v);
      owned.add(v.id);
    }
    for (const [list, shelfStatus] of [[toRead, "want"], [readingNow, "reading"], [haveRead, "read"]] as const) {
      for (const v of list) {
        if (!volumes.has(v.id)) volumes.set(v.id, v);
        status.set(v.id, shelfStatus);
      }
    }

    const upsertShelf = db().prepare(
      `INSERT INTO shelf (book_id, status, owned, added_at) VALUES (@id, @status, @owned, @now)
       ON CONFLICT(book_id) DO UPDATE SET
         owned = MAX(shelf.owned, excluded.owned),
         status = CASE WHEN shelf.status = 'library' THEN excluded.status ELSE shelf.status END`,
    );
    for (const volume of volumes.values()) {
      const id = `g_${volume.id}`;
      if (!getShelfEntry(id)) summary.added++;
      saveBook(bookFromGoogle(volume), false);
      upsertShelf.run({
        id,
        status: status.get(volume.id) ?? "library",
        owned: owned.has(volume.id) ? 1 : 0,
        now: new Date().toISOString(),
      });
    }
    summary.books = volumes.size;

    for (const volumeId of owned) await syncProgress(volumes.get(volumeId)!, summary);

    logSync(true, describe(summary));
    return summary;
  } catch (error) {
    logSync(false, error instanceof Error ? error.message : String(error));
    throw error;
  }
}

/** Whichever side moved last wins. */
async function syncProgress(volume: GoogleVolume, summary: SyncSummary): Promise<void> {
  const id = `g_${volume.id}`;
  const local = getShelfEntry(id)!;
  const pageCount = volume.volumeInfo?.pageCount || undefined;
  const remote =
    volume.userInfo?.readingPosition ??
    (await call<GoogleReadingPosition>(`/mylibrary/readingpositions/${encodeURIComponent(volume.id)}`));

  const remoteAt = remote?.updated ? Date.parse(remote.updated) : 0;
  const localAt = local.progressAt ? Date.parse(local.progressAt) : 0;
  const savePosition = db().prepare("UPDATE shelf SET play_position = ?, play_position_at = ? WHERE book_id = ?");

  if (remote && remoteAt > localAt) {
    const raw = remote.gbTextPosition ?? remote.gbImagePosition ?? remote.epubCfiPosition ?? remote.pdfPosition;
    savePosition.run(raw ?? null, remote.updated ?? null, id);
    const progress = progressFromPosition(remote, pageCount);
    if (progress === undefined) {
      summary.unreadable++;
      return;
    }
    setProgress(id, progress, remote.updated);
    if (local.status === "library" && progress > 0 && progress < 1) {
      db().prepare("UPDATE shelf SET status = 'reading' WHERE book_id = ?").run(id);
    }
    summary.pulled++;
    return;
  }

  if (localAt > remoteAt && local.progress > 0 && pageCount) {
    const position = positionFromProgress(local.progress, pageCount, local.playPosition);
    const params = new URLSearchParams({ position, timestamp: local.progressAt!, action: "scroll" });
    try {
      await call(`/mylibrary/readingpositions/${encodeURIComponent(volume.id)}/setPosition?${params}`, "POST");
      savePosition.run(position, local.progressAt!, id);
      summary.pushed++;
    } catch {
      summary.pushFailed++;
    }
  }
}

function describe(s: SyncSummary): string {
  const parts = [`${s.books} books (${s.added} new)`, `${s.pulled} progress updates from Play Books`, `${s.pushed} sent to Play Books`];
  if (s.pushFailed) parts.push(`${s.pushFailed} could not be sent`);
  if (s.unreadable) parts.push(`${s.unreadable} positions could not be read as a percentage`);
  return parts.join(", ");
}

function logSync(ok: boolean, summary: string): void {
  db().prepare("INSERT INTO sync_log (at, ok, summary) VALUES (?, ?, ?)").run(new Date().toISOString(), ok ? 1 : 0, summary);
}

export function lastSyncs(limit = 5): { at: string; ok: boolean; summary: string }[] {
  const rows = db().prepare("SELECT at, ok, summary FROM sync_log ORDER BY id DESC LIMIT ?").all(limit) as {
    at: string;
    ok: number;
    summary: string;
  }[];
  return rows.map((r) => ({ at: r.at, ok: r.ok === 1, summary: r.summary }));
}
