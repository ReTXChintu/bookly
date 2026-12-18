"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useMemo, useState } from "react";
import { logoutAction } from "@/app/actions";
import { ago, type Narrator } from "@/lib/studio-shared";
import { BrandMark, SIcon } from "./Icons";
import { PlayerProvider } from "./usePlayer";
import { Toaster } from "./Toaster";

type Status = { narrator: Narrator; pipeline: number; library: number };
const StatusContext = createContext<(next: Partial<Status>) => void>(() => undefined);

/** Lets a page with fresher numbers (the Narrate rail) update the top bar's counts and narrator pill. */
export function useStudioStatus() {
  return useContext(StatusContext);
}

const TABS = [
  { href: "/admin", label: "Narrate", count: "pipeline" as const },
  { href: "/admin/library", label: "Library", count: "library" as const },
  { href: "/admin/settings", label: "Settings", count: null },
];

export function narratorPill(n: Narrator): { label: string; tone: "" | "sx-off" | "sx-warn" } {
  if (n.laptop) {
    if (n.live) return { label: "Laptop relay live", tone: "" };
    return { label: n.seenAt ? `Laptop relay off · seen ${ago(n.seenAt)}` : "Laptop relay not started", tone: "sx-off" };
  }
  if (n.problem) return { label: `Can’t reach ${n.host}`, tone: "sx-warn" };
  return { label: `Narrator: ${n.host}`, tone: "" };
}

/** The studio's frame: brand, the three tabs with a sliding marker, the narrator's state, the way back. */
export function StudioShell({ initial, children }: { initial: Status; children: React.ReactNode }) {
  const path = usePathname();
  const [status, setStatus] = useState(initial);
  const update = useMemo(() => (next: Partial<Status>) => setStatus((s) => ({ ...s, ...next })), []);
  const current = path.startsWith("/admin/library") ? 1 : path.startsWith("/admin/settings") ? 2 : 0;
  const pill = narratorPill(status.narrator);

  return (
    <StatusContext.Provider value={update}>
      <PlayerProvider>
        <Toaster>
          <div className="sx">
            <header className="sx-top">
              <Link href="/admin" className="sx-brand" style={{ textDecoration: "none", color: "#F4EFE6" }} aria-label="Bookly Studio, Narrate">
                <BrandMark />
                <span className="sx-brand-n">Bookly</span>
                <span className="sx-studio">Studio</span>
              </Link>
              <nav className="sx-tabs" aria-label="Studio sections">
                <span className="sx-tab-ind" style={{ transform: `translateX(${current * 100}%)` }} aria-hidden="true" />
                {TABS.map((tab, i) => {
                  const count = tab.count ? status[tab.count] : null;
                  return (
                    <Link key={tab.href} href={tab.href} className={`sx-tab ${i === current ? "sx-on" : ""}`} aria-current={i === current ? "page" : undefined}>
                      {tab.label}
                      {count !== null ? <span className="sx-tcount">{count}</span> : null}
                    </Link>
                  );
                })}
              </nav>
              <div className="sx-top-r">
                <span className={`sx-live ${pill.tone}`} role="status">
                  <span className="sx-dot" aria-hidden="true" />
                  {pill.label}
                </span>
                <Link className="sx-back" href="/" aria-label="Back to reading">
                  <SIcon name="back" />
                  <span className="sx-back-t">Back to reading</span>
                </Link>
                <form action={logoutAction}>
                  <button type="submit" className="sx-signout" aria-label="Sign out" title="Sign out">
                    <SIcon name="signout" />
                  </button>
                </form>
              </div>
            </header>
            <div className="sx-main">{children}</div>
          </div>
        </Toaster>
      </PlayerProvider>
    </StatusContext.Provider>
  );
}
