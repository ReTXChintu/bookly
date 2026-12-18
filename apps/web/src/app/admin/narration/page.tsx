import Link from "next/link";
import { narrationAction } from "@/app/actions";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Cover } from "@/components/BookCard";
import { Icon } from "@/components/Icon";
import { SubmitButton } from "@/components/SubmitButton";
import { VoiceSamples } from "@/components/VoiceSamples";
import { ago } from "@/components/format";
import { DEFAULT_VOICE, VOICES } from "@/lib/audio";
import { narrationOverview, type NarrationItem, type ReadyItem } from "@/lib/narration";

function voiceName(id?: string): string {
  return VOICES.find((v) => v.id === id)?.label.split(" (")[0] ?? "a voice";
}

function Row({ item, children, detail }: { item: { book: NarrationItem["book"] }; children?: React.ReactNode; detail: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-border py-3.5 first:border-t-0">
      {/* Only the cover and title are links: the detail line can hold links of its own. */}
      <div className="flex min-w-0 flex-[1_1_320px] items-center gap-3.5">
        <Link href={`/admin/books/${encodeURIComponent(item.book.id)}`} tabIndex={-1} aria-hidden="true" className="w-11 shrink-0">
          <Cover book={item.book} size="sm" />
        </Link>
        <span className="flex min-w-0 flex-col">
          <Link href={`/admin/books/${encodeURIComponent(item.book.id)}`} className="truncate font-semibold hover:underline">
            {item.book.title}
          </Link>
          <span className="truncate text-sm text-muted">{item.book.authors.join(", ") || "Unknown author"}</span>
          <span className="text-[13px] text-muted">{detail}</span>
        </span>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </li>
  );
}

function Button({ bookId, intent, label, icon, danger }: { bookId: string; intent: string; label: string; icon?: "up" | "down"; danger?: boolean }) {
  return (
    <form action={narrationAction}>
      <input type="hidden" name="bookId" value={bookId} />
      <input type="hidden" name="intent" value={intent} />
      <SubmitButton className={`btn ${danger ? "btn-danger" : ""}`} aria-label={icon ? label : undefined} title={icon ? label : undefined} pendingLabel="…">
        {icon ? <Icon name={icon} size={18} /> : label}
      </SubmitButton>
    </form>
  );
}

function NarrateButton({ item }: { item: ReadyItem }) {
  return (
    <form action={narrationAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="bookId" value={item.book.id} />
      <input type="hidden" name="intent" value={item.from === "free" ? "narrate-free" : item.from === "archive" ? "narrate-archive" : "narrate-upload"} />
      {item.upload ? <input type="hidden" name="item" value={item.upload.id} /> : null}
      <label className="sr-only" htmlFor={`voice-${item.book.id}`}>Voice</label>
      <select id={`voice-${item.book.id}`} name="model" defaultValue={DEFAULT_VOICE} className="field h-10 w-auto py-0 text-sm">
        {VOICES.map((v) => (
          <option key={v.id} value={v.id}>{v.label}</option>
        ))}
      </select>
      <SubmitButton className="btn btn-primary" pendingLabel={item.from === "upload" ? "Adding…" : "Fetching the EPUB…"}>
        Narrate
      </SubmitButton>
    </form>
  );
}

function Section({ title, hint, children, count }: { title: string; hint?: React.ReactNode; children: React.ReactNode; count?: number }) {
  return (
    <section className="panel flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="title-card">{title}</h2>
        {count !== undefined ? <span className="text-sm text-muted">{count}</span> : null}
      </div>
      {hint ? <p className="hint">{hint}</p> : null}
      {children}
    </section>
  );
}

export default async function NarrationPage({ searchParams }: PageProps<"/admin/narration">) {
  const { problem } = await searchParams;
  const n = await narrationOverview();
  const busy = n.running.length > 0 || n.queue.some((item) => item.status.state === "queued");

  return (
    <div className="flex flex-col gap-6">
      {busy ? <AutoRefresh seconds={20} /> : null}
      <div className="flex flex-col gap-1.5">
        <h1 className="title-screen">Narration</h1>
        <p className="text-[15px] text-muted">
          Nothing is narrated until you press Narrate. Books are narrated one at a time, top of the queue first.{" "}
          {n.fromLaptop ? (
            n.laptopLive ? (
              <>Your laptop is narrating now.</>
            ) : (
              <>
                They are narrated while <code>pnpm narrate --watch</code> runs on your laptop
                {n.laptopSeenAt ? <> (last seen {ago(n.laptopSeenAt)})</> : <> (not seen yet)</>}.
              </>
            )
          ) : (
            <>They are narrated on {n.host}.</>
          )}
        </p>
      </div>
      {typeof problem === "string" ? <p className="notice notice-danger" role="alert">{problem}</p> : null}

      <div className="grid items-start gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(560px,100%),1fr))]">
        <div className="flex min-w-0 flex-col gap-5">
          <Section title="Narrating now">
            {n.running.length === 0 ? (
              <p className="hint">Nothing is being narrated.</p>
            ) : (
              <ul>
                {n.running.map((item) => (
                  <Row
                    key={item.book.id}
                    item={item}
                    detail={`${voiceName(item.status.model)} · ${item.status.percent}% · ${item.status.tracksReady} of ${item.status.tracksTotal || "?"} chapters ready${item.status.minutesLeft ? ` · about ${item.status.minutesLeft} min left` : ""}`}
                  >
                    {item.status.tracksReady > 0 ? <Link href={`/listen/${item.book.id}`} className="btn">Listen</Link> : null}
                    <Button bookId={item.book.id} intent="pause" label="Pause" />
                    <Button bookId={item.book.id} intent="cancel" label="Cancel" danger />
                  </Row>
                ))}
              </ul>
            )}
            {n.running[0] ? (
              <div className="bar mt-1" role="progressbar" aria-label="Narration progress" aria-valuenow={n.running[0].status.percent} aria-valuemin={0} aria-valuemax={100}>
                <div style={{ width: `${n.running[0].status.percent}%` }} />
              </div>
            ) : null}
          </Section>

          <Section title="Queue" count={n.queue.length} hint={n.queue.length ? "Narrated in this order. Paused books are skipped until you resume them." : undefined}>
            {n.queue.length === 0 ? (
              <p className="hint">The queue is empty. Pick a book below and press Narrate.</p>
            ) : (
              <ol>
                {n.queue.map((item, i) => (
                  <Row
                    key={item.book.id}
                    item={item}
                    detail={`${i + 1}. ${voiceName(item.status.model)}${item.status.state === "paused" ? ` · paused${item.status.tracksReady ? `, ${item.status.tracksReady} chapters done` : ""}` : ""}`}
                  >
                    <Button bookId={item.book.id} intent="up" label="Move up" icon="up" />
                    <Button bookId={item.book.id} intent="down" label="Move down" icon="down" />
                    {item.status.state === "paused" ? (
                      <Button bookId={item.book.id} intent="resume" label="Resume" />
                    ) : (
                      <Button bookId={item.book.id} intent="pause" label="Pause" />
                    )}
                    <Button bookId={item.book.id} intent="cancel" label="Remove" danger />
                  </Row>
                ))}
              </ol>
            )}
          </Section>

          {n.failed.length ? (
            <Section title="Stopped with a problem">
              <ul>
                {n.failed.map((item) => (
                  <Row key={item.book.id} item={item} detail={item.status.error ?? "Narration stopped."}>
                    <Button bookId={item.book.id} intent="resume" label="Try again" />
                    <Button bookId={item.book.id} intent="cancel" label="Remove" danger />
                  </Row>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <section id="voices" className="panel flex min-w-0 scroll-mt-4 flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="title-card">Hear the voices</h2>
              <p className="hint">The same lines read by each voice, narrated exactly as a book would be. Pick the one you like before you press Narrate.</p>
            </div>
            <VoiceSamples />
          </section>

          <Section
            title="Ready to narrate"
            count={n.ready.length}
            hint={
              <>
                Books whose EPUB you uploaded, and books on your shelves with a free public-domain edition (Project Gutenberg or Internet Archive) or,
                failing that, an EPUB an Internet Archive member uploaded. To add another, upload its EPUB under{" "}
                <Link href="/admin/books" className="link">Books</Link>.
              </>
            }
          >
            {n.ready.length === 0 ? (
              <p className="hint">
                Nothing ready. Upload an EPUB under <Link href="/admin/books" className="link">Books</Link>, or shelve a public-domain classic.
              </p>
            ) : (
              <ul>
                {n.ready.map((item) => (
                  <Row
                    key={item.book.id}
                    item={item}
                    detail={
                      item.from === "upload" ? (
                        "Your uploaded EPUB"
                      ) : item.upload ? (
                        <>
                          Internet Archive upload:{" "}
                          <a href={item.upload.pageUrl} target="_blank" rel="noreferrer" className="underline">
                            {item.upload.title}
                          </a>{" "}
                          · <Link href={`/admin/books/${encodeURIComponent(item.book.id)}#archive`} className="underline">other copies</Link>
                        </>
                      ) : (
                        <>
                          Free edition:{" "}
                          <a href={item.edition!.pageUrl} target="_blank" rel="noreferrer" className="underline">
                            {item.edition!.label}
                          </a>
                          {item.edition!.clean ? "" : " · read from page scans, may narrate less smoothly"}
                        </>
                      )
                    }
                  >
                    <NarrateButton item={item} />
                  </Row>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Narrated" count={n.done.length}>
            {n.done.length === 0 ? (
              <p className="hint">Nothing narrated yet.</p>
            ) : (
              <ul>
                {n.done.map((item) => (
                  <Row key={item.book.id} item={item} detail={`${voiceName(item.status.model)} · ${item.status.tracksReady} chapters`}>
                    <Link href={`/listen/${item.book.id}`} className="btn btn-primary">
                      Listen
                    </Link>
                    <Link href={`/admin/books/${encodeURIComponent(item.book.id)}#audiobook`} className="btn">
                      Narrate again
                    </Link>
                  </Row>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
