import fs from "node:fs";
import { headers } from "next/headers";
import { changePasswordAction, disconnectPlayAction, saveSettingsAction, syncPlayAction } from "@/app/actions";
import { removeKeysAction } from "@/app/admin/actions";
import { SIcon } from "@/components/studio/Icons";
import { ConfirmSubmit, PasswordFields, SecretField, Submit } from "@/components/studio/settings/SettingsBits";
import { FlashToast } from "@/components/studio/Toaster";
import { getSetting } from "@/lib/db";
import { claudeConfigured } from "@/lib/digest";
import { googleOwner, lastSyncs, playConfigured, playConnected, redirectUri } from "@/lib/play";
import { narratorState } from "@/lib/studio";
import { ago } from "@/lib/studio-shared";
import { APK_FILE, APP_VERSION } from "@/lib/version";

const PASSWORD_MESSAGES: Record<string, { text: string; kind: "ok" | "danger" }> = {
  wrong: { text: "The current password is not correct.", kind: "danger" },
  short: { text: "Use at least 8 characters for the new password.", kind: "danger" },
  changed: { text: "Password changed. Other devices have been signed out.", kind: "ok" },
};
const PLAY_ERRORS: Record<string, string> = {
  denied: "Google sign-in was cancelled.",
  state: "The Google sign-in could not be verified. Try connecting again.",
  failed: "Google did not accept the sign-in. Check the client ID, the secret and the redirect address.",
  "other-account": "That is a different Google account from the one already linked. Disconnect first to link another.",
  "no-refresh": "Google did not grant lasting access. In your Google account, remove Bookly’s access, then connect again.",
};
const NAMES: Record<string, string> = {
  google_client_id: "Google client ID",
  google_client_secret: "Google client secret",
  google_api_key: "Google Books API key",
  anthropic_api_key: "Claude API key",
  hardcover_token: "Hardcover API token",
  nyt_api_key: "New York Times API key",
  reddit_client_id: "Reddit client ID",
  reddit_client_secret: "Reddit client secret",
  tts_host: "Narration computer",
};

/** The last characters of a saved secret, enough to tell which key it is without showing it. */
function ending(key: string): string | undefined {
  const value = getSetting(key);
  return value ? value.slice(-4) : undefined;
}

function SavedPill({ saved }: { saved: boolean }) {
  return saved ? (
    <span className="sx-pill sx-b-ok sx-badge">
      <SIcon name="check" strokeWidth={2.4} />
      Saved
    </span>
  ) : (
    <span className="sx-pill sx-b-none">Not set</span>
  );
}

type KeyRow = { names: string[]; title: string; purpose: string; note?: string; placeholder?: string };

/** One API key (or a pair): saved state, what it is for, the field with its eye button, Save or Replace, and Remove. */
function KeyRowForm({ row }: { row: KeyRow }) {
  const tails = row.names.map(ending);
  const saved = tails.every(Boolean);
  const pair = row.names.length === 2;
  return (
    <form action={saveSettingsAction} className="sx-keyrow" id={row.names[0]}>
      <div style={{ minWidth: 0 }}>
        <p className="sx-kname">
          {row.title}
          <SavedPill saved={saved} />
        </p>
        <p className="sx-kpurpose">{row.purpose}</p>
        {row.note ? <p className="sx-knote">{row.note}</p> : null}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
        {pair ? (
          <label className="sx-fld">
            <span className="sx-lbl">Client ID</span>
            <input
              className="sx-input sx-mono"
              style={{ fontSize: 14 }}
              name={row.names[0]}
              placeholder={tails[0] ? `Saved · ends in …${tails[0]}` : "Paste the client ID"}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        ) : null}
        <SecretField
          id={`f-${row.names[pair ? 1 : 0]}`}
          name={row.names[pair ? 1 : 0]}
          label={pair ? "Client secret" : "Key"}
          placeholder={tails[pair ? 1 : 0] ? `Saved · ends in …${tails[pair ? 1 : 0]} · type to replace` : (row.placeholder ?? "Paste the key")}
        />
      </div>
      <div className="sx-kacts">
        <Submit className="sx-btn sx-btn-gold sx-btn-sm" pending="Saving…">
          {saved ? "Replace" : "Save"}
        </Submit>
        {tails.some(Boolean) ? (
          // Remove submits its own form (placed outside this one), named by id.
          <ConfirmSubmit label="Remove" question="Remove this key? Bookly stops using it." confirm="Remove" formId={`remove-${row.names[0]}`} />
        ) : null}
      </div>
    </form>
  );
}

const KEY_ROWS: KeyRow[] = [
  { names: ["google_api_key"], title: "Google Books API key", purpose: "Optional. Search, covers and Google Books ratings work without it, but a key raises Google’s daily limit." },
  { names: ["anthropic_api_key"], title: "Claude API key", purpose: "Writes the review digest when you ask for one (a few cents each).", placeholder: "sk-ant-…" },
  { names: ["hardcover_token"], title: "Hardcover API token", purpose: "Hardcover’s rating and reader reviews. On hardcover.app: Settings › Hardcover API › New API key." },
  { names: ["nyt_api_key"], title: "New York Times API key", purpose: "Best-seller weeks and New York Times reviews.", note: "Sign-ups are closed; existing keys end 4 Jan 2027." },
  { names: ["reddit_client_id", "reddit_client_secret"], title: "Reddit client ID + secret", purpose: "Reader discussions from Reddit. Make a “script” app at reddit.com/prefs/apps; both halves are needed." },
];

export default async function SettingsPage({ searchParams }: PageProps<"/admin/settings">) {
  const query = await searchParams;
  const one = (key: string) => (typeof query[key] === "string" ? (query[key] as string) : undefined);
  const requestHeaders = await headers();
  const host = requestHeaders.get("host") ?? "";
  const origin = `${requestHeaders.get("x-forwarded-proto") ?? "http"}://${host}`;

  const configured = playConfigured();
  const connected = playConnected();
  const owner = googleOwner();
  const syncs = lastSyncs();
  const playError = PLAY_ERRORS[one("play") ?? ""];
  const { laptop, live, seenAt, problem, host: ttsHost } = narratorState();
  const apkReady = fs.existsSync(APK_FILE);
  const savedKeys = KEY_ROWS.filter((row) => row.names.every((n) => getSetting(n))).length;

  // One toast for whatever the last form did.
  const saved = (one("saved") ?? "").split(",").filter((k) => NAMES[k]);
  const removed = (one("removed") ?? "").split(",").filter((k) => NAMES[k]);
  let flash: { text: string; kind: "ok" | "danger" | "info" } | undefined;
  if (saved.length) flash = { text: `${saved.map((k) => NAMES[k]).join(" and ")} saved`, kind: "ok" };
  else if (removed.length) flash = { text: `${removed.map((k) => NAMES[k]).join(" and ")} removed`, kind: "danger" };
  else if (PASSWORD_MESSAGES[one("password") ?? ""]) flash = PASSWORD_MESSAGES[one("password") ?? ""];
  else if (one("sync") === "done") flash = { text: "Synced with Google Play Books", kind: "ok" };
  else if (one("sync") === "failed") flash = { text: "The sync with Google Play Books failed. The reason is in the card.", kind: "danger" };
  else if (one("play") === "connected") flash = { text: "Google account connected", kind: "ok" };

  return (
    <main className="sx-screen" style={{ padding: "30px var(--sx-pad, 32px) 120px", display: "flex", flexDirection: "column", gap: 20 }} aria-labelledby="set-h">
      <FlashToast text={flash?.text} kind={flash?.kind} />
      <header className="sx-rise" style={{ ["--i" as string]: 0 }}>
        <p className="sx-eyebrow">Settings</p>
        <h1 id="set-h" className="sx-disp sx-h1" style={{ marginTop: 8 }}>
          Accounts and keys
        </h1>
      </header>

      {/* Remove forms for the key rows: buttons inside the rows submit these by id. */}
      {KEY_ROWS.map((row) => (
        <form key={row.names[0]} id={`remove-${row.names[0]}`} action={removeKeysAction} hidden>
          {row.names.map((n) => (
            <input key={n} type="hidden" name="key" value={n} />
          ))}
        </form>
      ))}

      <div className="sx-sgrid">
        <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <section className="sx-card" style={{ ["--i" as string]: 1 }} aria-labelledby="h-google">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
              <div>
                <p className="sx-eyebrow">Library sync</p>
                <h2 id="h-google" className="sx-h2">
                  Google and Play Books
                </h2>
              </div>
              {connected ? (
                <span className="sx-pill sx-b-ok sx-badge">
                  <SIcon name="check" strokeWidth={2.4} />
                  Connected
                </span>
              ) : (
                <span className="sx-pill sx-b-none">Not connected</span>
              )}
            </div>
            <p className="sx-sub">
              {connected
                ? "Bookly reads your Play Books library and keeps reading progress the same in both places; whichever side changed last wins."
                : "Connect your Google account to sign in with Google and bring in your Google Play Books library."}
              {connected && owner?.email ? (
                <>
                  {" "}
                  Linked to <strong style={{ color: "#F4EFE6" }}>{owner.email}</strong>; only that account can sign in.
                </>
              ) : null}
            </p>
            {playError ? (
              <p className="sx-noticebar sx-bad" role="alert">
                <SIcon name="alert" />
                <span>{playError}</span>
              </p>
            ) : null}
            {connected ? (
              <>
                {syncs.length ? (
                  <ul className="sx-synclog">
                    {syncs.slice(0, 3).map((sync, i) => (
                      <li key={sync.at} className={sync.ok ? "" : "sx-bad"}>
                        <span style={{ color: "#8C8AA3", whiteSpace: "nowrap" }}>{i === 0 ? `Last sync ${ago(sync.at)}` : ago(sync.at)} ·</span>
                        <span>{sync.ok ? sync.summary : `Failed: ${sync.summary}`}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="sx-muted">Not synced yet.</p>
                )}
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  <form action={syncPlayAction}>
                    <Submit className="sx-btn sx-btn-gold" pending="Syncing…">
                      <SIcon name="sync" />
                      Sync now
                    </Submit>
                  </form>
                  {!owner ? (
                    <a href="/api/auth/google/start" className="sx-btn">
                      Link for Google sign-in
                    </a>
                  ) : null}
                  <form action={disconnectPlayAction} style={{ display: "contents" }}>
                    <ConfirmSubmit label="Disconnect" question="Disconnect Google? Play Books sync stops; your books stay." confirm="Disconnect" pending="Disconnecting…" />
                  </form>
                </div>
              </>
            ) : (
              <>
                <details className="sx-details" open={!configured}>
                  <summary className="sx-linkish">
                    <SIcon name="down" strokeWidth={2} className="sx-chev" />
                    How to set it up (once)
                  </summary>
                  <ol className="sx-steps-list" style={{ marginTop: 8 }}>
                    <li>
                      Signed in with your personal Google account, open{" "}
                      <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">
                        Google Cloud Console
                      </a>{" "}
                      and create a project called Bookly.
                    </li>
                    <li>In APIs &amp; Services › Library, find the Books API and press Enable.</li>
                    <li>In Google Auth Platform, press Get started: app name Bookly, your email, audience External. Under Audience, press Publish app (in Testing, Google ends the connection after 7 days).</li>
                    <li>
                      Under Clients, create a Web application client with this authorised redirect URI, and copy the secret straight away:
                      <code className="sx-code">{redirectUri(origin)}</code>
                    </li>
                    <li>Paste the client ID and secret below, save, then press Connect. Google warns the app is not verified: choose Advanced, then Go to Bookly.</li>
                  </ol>
                </details>
                <form action={saveSettingsAction} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <label className="sx-fld">
                    <span className="sx-lbl">Client ID</span>
                    <input name="google_client_id" defaultValue={getSetting("google_client_id") ?? ""} className="sx-input sx-mono" style={{ fontSize: 14 }} autoComplete="off" spellCheck={false} />
                  </label>
                  <SecretField
                    id="google_client_secret"
                    name="google_client_secret"
                    label="Client secret"
                    placeholder={ending("google_client_secret") ? `Saved · ends in …${ending("google_client_secret")}` : "Paste the client secret"}
                  />
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <Submit className="sx-btn" pending="Saving…">
                      Save
                    </Submit>
                    {configured ? (
                      <a href="/api/auth/google/start" className="sx-btn sx-btn-gold">
                        Connect Google account
                      </a>
                    ) : null}
                  </div>
                </form>
              </>
            )}
          </section>

          <section className="sx-card" style={{ ["--i" as string]: 2 }} aria-labelledby="h-host">
            <div>
              <p className="sx-eyebrow">Where voices are made</p>
              <h2 id="h-host" className="sx-h2">
                Narration computer
              </h2>
            </div>
            <form action={saveSettingsAction} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
              <label className="sx-fld" style={{ flex: "1 1 200px" }}>
                <span className="sx-lbl">SSH host, or laptop</span>
                <input className="sx-input sx-mono" name="tts_host" defaultValue={ttsHost} spellCheck={false} autoComplete="off" style={{ fontSize: 14 }} />
              </label>
              <Submit className="sx-btn" pending="Saving…">
                Save
              </Submit>
            </form>
            <p className="sx-sub">
              <span className="sx-mono" style={{ color: "#F4EFE6" }}>
                laptop
              </span>{" "}
              means laptop mode: this server can’t reach the office Mac mini, so your laptop runs{" "}
              <span className="sx-mono" style={{ color: "#F4EFE6" }}>
                pnpm narrate --watch
              </span>
              , picks up queued books and hands them to the Mac mini.
            </p>
            <div
              className={`sx-live ${laptop ? (live ? "" : "sx-off") : problem ? "sx-warn" : ""}`}
              style={{ borderRadius: 14, minHeight: 0, padding: "12px 14px", alignItems: "flex-start", fontWeight: 600, fontSize: 14, lineHeight: 1.4 }}
              role="status"
            >
              <span className="sx-dot" style={{ marginTop: 5 }} aria-hidden="true" />
              <span>
                {laptop
                  ? live
                    ? "Your laptop is relaying narration to the Mac mini."
                    : `Laptop mode: queued books wait until pnpm narrate --watch runs on your laptop${seenAt ? ` (last seen ${ago(seenAt)})` : " (not seen yet)"}.`
                  : problem
                    ? `Could not reach ${ttsHost}: ${problem}`
                    : `Bookly sends narration to ${ttsHost} over SSH, one book at a time.`}
              </span>
            </div>
          </section>

          <section className="sx-card" style={{ ["--i" as string]: 3 }} aria-labelledby="h-app">
            <div>
              <p className="sx-eyebrow">This install</p>
              <h2 id="h-app" className="sx-h2">
                App
              </h2>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
              <div style={{ width: 56, height: 56, borderRadius: 16, background: "#F5B544", color: "#1B1203", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 18px 40px -14px rgba(245,181,68,.6)" }}>
                <SIcon name="book" size={30} />
              </div>
              <div style={{ minWidth: 0, flex: "1 1 180px" }}>
                <p className="sx-disp" style={{ fontSize: 20 }}>
                  {APP_VERSION === "dev" ? "Development build" : `Running v${APP_VERSION}`}
                </p>
                <p className="sx-mono" style={{ color: "#8C8AA3", marginTop: 4 }}>
                  {host}
                </p>
              </div>
              {apkReady ? (
                <a href="/Bookly.apk" className="sx-btn" download>
                  <SIcon name="download" />
                  Bookly.apk
                </a>
              ) : (
                <span className="sx-muted">No Android build on this server yet</span>
              )}
            </div>
          </section>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
          <section className="sx-card" style={{ ["--i" as string]: 4 }} aria-labelledby="h-keys">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
              <div>
                <p className="sx-eyebrow">Stored on your server, never shown again</p>
                <h2 id="h-keys" className="sx-h2">
                  API keys
                </h2>
              </div>
              <span className="sx-pill sx-b-ok">
                {savedKeys} of {KEY_ROWS.length} saved
              </span>
            </div>
            {!claudeConfigured() ? <p className="sx-muted">Add a Claude key to get a digest of each book’s reviews.</p> : null}
            <div>
              {KEY_ROWS.map((row) => (
                <KeyRowForm key={row.names[0]} row={row} />
              ))}
            </div>
          </section>

          <section className="sx-card" style={{ ["--i" as string]: 5 }} aria-labelledby="h-pw">
            <div>
              <p className="sx-eyebrow">Sign-in</p>
              <h2 id="h-pw" className="sx-h2">
                Change password
              </h2>
            </div>
            <p className="sx-muted" style={{ marginTop: -6 }}>
              One password opens the web app and the phone app. Changing it signs the phone out.
            </p>
            <form action={changePasswordAction} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <PasswordFields />
            </form>
          </section>
        </div>
      </div>
    </main>
  );
}
