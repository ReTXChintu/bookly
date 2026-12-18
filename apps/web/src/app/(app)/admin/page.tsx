import fs from "node:fs";
import { APK_FILE, APP_VERSION } from "@/lib/version";
import { headers } from "next/headers";
import Link from "next/link";
import { audioAction, changePasswordAction, disconnectPlayAction, saveSettingsAction, syncPlayAction } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { NarrateForm } from "@/components/NarrateForm";
import { PasswordInput } from "@/components/PasswordInput";
import { SubmitButton } from "@/components/SubmitButton";
import { ago } from "@/components/format";
import { DEFAULT_VOICE, VOICES, audioStatus, listJobs, pumpProblem, type JobSummary } from "@/lib/audio";
import { listShelf } from "@/lib/books";
import { getSetting } from "@/lib/db";
import { claudeConfigured } from "@/lib/digest";
import { googleOwner, lastSyncs, playConfigured, playConnected, redirectUri } from "@/lib/play";

const PASSWORD_MESSAGES: Record<string, string> = {
  wrong: "The current password is not correct.",
  short: "Use at least 8 characters for the new password.",
  changed: "Password changed. Other devices have been signed out.",
};

const PLAY_ERRORS: Record<string, string> = {
  denied: "Google sign-in was cancelled.",
  state: "The Google sign-in could not be verified. Try connecting again.",
  failed: "Google did not accept the sign-in. Check the client ID, the secret and the redirect address.",
  "other-account": "That is a different Google account from the one already linked. Disconnect first to link another.",
  "no-refresh": "Google did not grant lasting access. In your Google account, remove Bookly's access, then connect again.",
};

const SYNC_MESSAGES: Record<string, string> = {
  done: "Synced with Google Play Books.",
  failed: "The sync with Google Play Books failed. The reason is in the list below.",
};

const JOB_STATES: Record<JobSummary["state"], { label: string; pill: string }> = {
  running: { label: "Narrating", pill: "pill-accent" },
  queued: { label: "Waiting", pill: "" },
  paused: { label: "Paused", pill: "" },
  failed: { label: "Failed", pill: "pill-fail" },
  done: { label: "Done", pill: "pill-ok" },
  cancelled: { label: "Cancelled", pill: "" },
  none: { label: "No job", pill: "" },
};

function leftText(minutes: number): string {
  return minutes >= 90 ? `about ${Math.round(minutes / 60)} hours left` : `about ${minutes} min left`;
}

function jobDetail(job: JobSummary): string {
  const chapters = `${job.tracksReady} of ${job.tracksTotal} chapters ready`;
  if (job.state === "running") return job.minutesLeft ? `${chapters} · ${leftText(job.minutesLeft)}` : chapters;
  if (job.state === "queued") return "Starts when the narration computer is free";
  if (job.state === "failed") return `Stopped with ${chapters}. ${job.error ?? "Unknown error."}`;
  if (job.state === "cancelled") return `Cancelled with ${chapters}`;
  return `${job.tracksReady} ${job.tracksReady === 1 ? "chapter" : "chapters"}, ready to play`;
}

/** One secret setting with its own Save button; an empty field keeps the stored value. */
function KeyField({ name, label, hint, stored, placeholder }: { name: string; label: string; hint: string; stored: boolean; placeholder?: string }) {
  return (
    <form action={saveSettingsAction} className="flex flex-col gap-1.5">
      <label htmlFor={name} className="label">{label}</label>
      <div className="flex gap-2.5">
        <PasswordInput id={name} name={name} mono autoComplete="off" placeholder={placeholder} aria-describedby={`${name}-hint`} />
        <SubmitButton className="btn btn-lg" pendingLabel="Saving…">Save</SubmitButton>
      </div>
      <span id={`${name}-hint`} className="hint">
        {hint} {stored ? "A key is saved; leave the field empty to keep it." : "No key saved yet."}
      </span>
    </form>
  );
}

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const apkReady = fs.existsSync(APK_FILE);
  const query = await searchParams;
  const one = (key: string) => (typeof query[key] === "string" ? (query[key] as string) : undefined);

  const requestHeaders = await headers();
  const origin = `${requestHeaders.get("x-forwarded-proto") ?? "http"}://${requestHeaders.get("host")}`;
  const configured = playConfigured();
  const connected = playConnected();
  const syncs = lastSyncs();
  const passwordCode = one("password") ?? "";
  const passwordMessage = PASSWORD_MESSAGES[passwordCode];
  const playError = PLAY_ERRORS[one("play") ?? ""];
  const syncCode = one("sync") ?? "";
  const jobs = listJobs();
  const narrationProblem = pumpProblem();

  const shelf = listShelf();
  const authors = new Map(shelf.map((book) => [book.id, book.authors.join(", ")]));
  const narratable = shelf
    .map((book) => {
      const status = jobs.find((job) => job.bookId === book.id) ?? audioStatus(book.id);
      return {
        id: book.id,
        title: book.title,
        author: book.authors.join(", "),
        hasEpub: status.hasEpub,
        busy: status.state === "queued" || status.state === "running",
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
  const count = (state: JobSummary["state"]) => jobs.filter((job) => job.state === state).length;
  const jobCounts = [
    [count("running"), "narrating"],
    [count("queued"), "waiting"],
    [count("failed"), "failed"],
    [count("cancelled"), "cancelled"],
    [count("done"), "done"],
  ].filter(([n]) => n) as [number, string][];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="title-screen">Admin</h1>
        <span className="text-[15px] leading-normal text-muted">Settings for your Bookly server: Play Books sync, audiobooks, keys and your password. Running {APP_VERSION === "dev" ? "a development build" : `v${APP_VERSION}`}{apkReady ? <>; <a href="/Bookly.apk" className="link">get the Android app</a></> : null}.</span>
      </div>
      {one("saved") ? <p className="notice" role="status">Settings saved.</p> : null}

      <div className="flex flex-wrap items-stretch gap-5">
        {/* Google Play Books */}
        <section className="panel flex min-w-0 flex-[1_1_420px] flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="title-card">Google account and Play Books</h2>
            {connected ? (
              <span className="pill pill-ok">
                <Icon name="check" size={14} />
                Connected
              </span>
            ) : (
              <span className="pill">Not connected</span>
            )}
          </div>
          <p className="text-[15px] leading-normal text-body">
            Lets you sign in with Google on the web and in the phone app, brings in the books in your Play Books library, and keeps reading
            progress the same in both places. Whichever side changed last wins.
            {connected && googleOwner()?.email ? <> Linked to <strong>{googleOwner()?.email}</strong>; only that account can sign in.</> : null}
          </p>

          {playError ? <p className="notice notice-danger" role="alert">{playError}</p> : null}
          {SYNC_MESSAGES[syncCode] ? (
            <p className={`notice ${syncCode === "failed" ? "notice-danger" : ""}`} role="status">{SYNC_MESSAGES[syncCode]}</p>
          ) : null}

          {connected ? (
            <>
              {syncs.length ? (
                <ul className="flex flex-col gap-2 text-sm leading-snug">
                  {syncs.map((sync, i) => (
                    <li key={sync.at} className={`flex gap-2 ${sync.ok ? "text-body" : "text-danger"}`}>
                      {sync.ok ? <Icon name="check" size={16} className="mt-0.5 text-accent" /> : null}
                      <span>
                        <span className="text-muted">{i === 0 ? `Last sync ${ago(sync.at)}` : `${ago(sync.at)[0].toUpperCase()}${ago(sync.at).slice(1)}`} · </span>
                        {sync.ok ? sync.summary : `Failed: ${sync.summary}`}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="hint">Not synced yet.</p>
              )}
              <p className="hint">
                Play Books records a page, not a percentage, so progress is worked out from the page count and can be off by a few pages.
              </p>
              <div className="mt-auto flex flex-wrap gap-2.5 pt-1">
                <form action={syncPlayAction}>
                  <SubmitButton className="btn btn-lg btn-primary" pendingLabel="Syncing…">
                    <Icon name="sync" size={18} />
                    Sync now
                  </SubmitButton>
                </form>
                {!googleOwner() ? (
                  <a href="/api/auth/google/start" className="btn btn-lg">Link for Google sign-in</a>
                ) : null}
                <form action={disconnectPlayAction}>
                  <SubmitButton className="btn btn-lg btn-danger">Disconnect</SubmitButton>
                </form>
              </div>
            </>
          ) : (
            <>
              <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm leading-normal text-body">
                <li>In Google Cloud Console, create a project and enable the <strong>Books API</strong>.</li>
                <li>
                  Set up the OAuth consent screen as <strong>External</strong>, add your own Google account as a test user, then publish the app so
                  the connection does not expire after a week.
                </li>
                <li>
                  Create an <strong>OAuth client ID</strong> of type <strong>Web application</strong> with this authorised redirect URI:
                  <code className="mt-1 block rounded-lg bg-surface-2 px-2.5 py-1.5 font-mono text-xs break-all text-foreground">{redirectUri(origin)}</code>
                </li>
                <li>Paste the client ID and secret below, save, then connect. Use your personal Google account throughout.</li>
              </ol>
              <form action={saveSettingsAction} className="mt-auto flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="google_client_id" className="label">Client ID</label>
                  <input id="google_client_id" name="google_client_id" defaultValue={getSetting("google_client_id") ?? ""} className="field font-mono text-sm md:text-sm" autoComplete="off" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="google_client_secret" className="label">Client secret</label>
                  <PasswordInput id="google_client_secret" name="google_client_secret" mono autoComplete="off" aria-describedby="google_client_secret-hint" />
                  <span id="google_client_secret-hint" className="hint">
                    {getSetting("google_client_secret") ? "A secret is saved; leave the field empty to keep it." : "No secret saved yet."}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <SubmitButton className="btn btn-lg" pendingLabel="Saving…">Save</SubmitButton>
                  {configured ? (
                    <a href="/api/auth/google/start" className="btn btn-lg btn-primary">Connect Google account</a>
                  ) : null}
                </div>
              </form>
            </>
          )}
        </section>

        {/* Narrate a book */}
        <section id="narrate" className="panel flex min-w-0 flex-[2_1_560px] scroll-mt-4 flex-col gap-4">
          <h2 className="title-card">Narrate a book</h2>
          <NarrateForm books={narratable} voices={VOICES.map(({ id, label }) => ({ id, label }))} defaultVoice={DEFAULT_VOICE} />
        </section>
      </div>

      {/* Audiobook jobs */}
      <section className="panel flex flex-col gap-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
          <h2 className="title-card">Audiobook jobs</h2>
          {jobCounts.length ? <span className="text-sm text-muted">{jobCounts.map(([n, word]) => `${n} ${word}`).join(" · ")}</span> : null}
        </div>
        {narrationProblem ? (
          <p className="notice notice-danger" role="alert">Could not reach the narration computer: {narrationProblem}</p>
        ) : null}
        {jobs.length ? (
          <div className="overflow-x-auto">
            <table className="table-card min-w-[760px]">
              <thead>
                <tr>
                  <th scope="col" className="w-[26%] bg-background">Book</th>
                  <th scope="col" className="w-[19%] bg-background">Voice</th>
                  <th scope="col" className="w-[12%] bg-background">Status</th>
                  <th scope="col" className="w-[28%] bg-background">Progress</th>
                  <th scope="col" className="w-[15%] bg-background text-right!">Action</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => {
                  const busy = job.state === "running" || job.state === "queued";
                  const state = JOB_STATES[job.state];
                  return (
                    <tr key={job.bookId}>
                      <th scope="row" className="font-normal">
                        <div className="flex flex-col gap-0.5">
                          <Link href={`/book/${job.bookId}`} className="font-reading text-[17px] hover:underline">{job.title}</Link>
                          {authors.get(job.bookId) ? <span className="text-[13px] text-muted">{authors.get(job.bookId)}</span> : null}
                        </div>
                      </th>
                      <td>{VOICES.find((voice) => voice.id === job.model)?.label ?? job.model}</td>
                      <td>
                        <span className={`pill ${state.pill}`}>{state.label}</span>
                      </td>
                      <td>
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-2.5">
                            <div className="bar flex-1" role="progressbar" aria-valuenow={job.percent} aria-valuemin={0} aria-valuemax={100} aria-label={`Narration of ${job.title}`}>
                              <div className={job.state === "failed" ? "bg-danger!" : job.state === "done" ? "bg-ok!" : ""} style={{ width: `${job.percent}%` }} />
                            </div>
                            <span className="font-bold tabular-nums">{job.percent}%</span>
                          </div>
                          <span className={`text-[13px] ${job.state === "failed" ? "text-danger" : "text-muted"}`}>{jobDetail(job)}</span>
                        </div>
                      </td>
                      <td className="text-right!">
                        {busy || (job.hasEpub && job.state !== "done") ? (
                          <form action={audioAction} className="inline-flex">
                            <input type="hidden" name="bookId" value={job.bookId} />
                            <input type="hidden" name="intent" value={busy ? "cancel" : "renarrate"} />
                            {busy ? null : <input type="hidden" name="model" value={job.model ?? DEFAULT_VOICE} />}
                            <SubmitButton className="btn btn-inset px-3.5 text-sm" pendingLabel="Working…" aria-label={`${busy ? "Cancel" : "Try again"}: ${job.title}`}>
                              {busy ? "Cancel" : "Try again"}
                            </SubmitButton>
                          </form>
                        ) : (
                          // Narrating a finished book again replaces its audio, so the voice is chosen on the book's page first.
                          <Link href={`/book/${job.bookId}#audiobook`} className="btn btn-inset px-3.5 text-sm">
                            {job.state === "done" ? "Narrate again" : "Open book"}
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-[14px] bg-surface-2 px-[18px] py-4 text-[15px] text-body">Nothing narrated yet.</p>
        )}
        <form action={saveSettingsAction} className="flex flex-wrap items-end gap-2.5 border-t border-border pt-4">
          <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
            <label htmlFor="tts_host" className="label">Narration computer (SSH host name)</label>
            <input id="tts_host" name="tts_host" defaultValue={getSetting("tts_host") ?? "mac-mini"} className="field" autoComplete="off" />
          </div>
          <SubmitButton className="btn btn-lg" pendingLabel="Saving…">Save</SubmitButton>
          <span className="hint flex-[2_1_320px] self-center">
            Books are narrated on that computer over SSH, one at a time. Sentence timings are saved with the audio, so read-along works as soon as a
            chapter is ready. If this server cannot reach it, enter <code>laptop</code>: uploaded books then wait until you run{" "}
            <code>pnpm narrate</code> on your own computer, which narrates them on the Mac and brings the audio here.
          </span>
        </form>
      </section>

      <div className="flex flex-wrap items-stretch gap-5">
        {/* API keys */}
        <section className="panel flex min-w-0 flex-[1_1_480px] flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="title-card">API keys</h2>
            <span className="text-sm text-muted">Keys stay on your server. A key is hidden until you press its eye button.</span>
          </div>
          <KeyField
            name="google_api_key"
            label="Google Books API key"
            hint="Optional. Search works without it, but Google limits anonymous use; a key from the same Cloud project raises the limit."
            stored={Boolean(getSetting("google_api_key"))}
          />
          <KeyField
            name="anthropic_api_key"
            label="Claude API key for the review digest"
            hint={claudeConfigured() ? "Used when a digest is written or refreshed. Each one costs a few cents." : "Add a key to get a summary of each book’s reviews. Each one costs a few cents."}
            stored={Boolean(getSetting("anthropic_api_key"))}
            placeholder="sk-ant-…"
          />
          <KeyField
            name="hardcover_token"
            label="Hardcover API token"
            hint="Adds Hardcover’s rating and reader reviews. On hardcover.app, Settings, Hardcover API, New API key, with read:catalog, read:library:public and read:users."
            stored={Boolean(getSetting("hardcover_token"))}
          />
          <KeyField
            name="nyt_api_key"
            label="New York Times API key"
            hint="Adds the Times’s reviews and best-seller weeks. A free Books API key from developer.nytimes.com; the Times has closed sign-ups and plans to switch keys off on 4 Jan 2027."
            stored={Boolean(getSetting("nyt_api_key"))}
          />
          <KeyField
            name="reddit_client_id"
            label="Reddit app client ID"
            hint="Adds Reddit threads about the book. Make a “script” app at reddit.com/prefs/apps; Reddit now reviews new API requests first."
            stored={Boolean(getSetting("reddit_client_id"))}
          />
          <KeyField
            name="reddit_client_secret"
            label="Reddit app secret"
            hint="The secret shown under the same Reddit app. Both are needed."
            stored={Boolean(getSetting("reddit_client_secret"))}
          />
        </section>

        {/* Change password */}
        <section className="panel flex min-w-0 flex-[1_1_480px] flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="title-card">Change password</h2>
            <span className="text-sm text-muted">One password opens the web app and the phone app. Changing it signs the phone out.</span>
          </div>
          {passwordMessage ? (
            <p className={`notice ${passwordCode === "changed" ? "" : "notice-danger"}`} role="status">{passwordMessage}</p>
          ) : null}
          <form action={changePasswordAction} className="flex flex-1 flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="current" className="label">Current password</label>
              <PasswordInput id="current" name="current" autoComplete="current-password" required />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="next" className="label">New password</label>
              <PasswordInput id="next" name="next" autoComplete="new-password" minLength={8} required aria-describedby="next-hint" />
              <span id="next-hint" className="hint">At least 8 characters.</span>
            </div>
            <div className="mt-auto flex">
              <SubmitButton className="btn btn-lg btn-primary" pendingLabel="Saving…">
                <Icon name="lock" size={18} />
                Change password
              </SubmitButton>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
