"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Glyph } from "@/components/reader/Glyph";

const LINKS = [
  { href: "/", label: "Shelves", on: (path: string) => path === "/" },
  { href: "/search", label: "Search", on: (path: string) => path.startsWith("/search") },
];

/** The main sections of the app, as a pill; the one being looked at is marked. */
export function MainNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-1 rounded-full border border-border bg-surface p-1">
      {LINKS.map(({ href, label, on }) => {
        const current = on(path);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={`flex min-h-10 items-center rounded-full px-[18px] text-sm font-bold transition hover:brightness-125 active:scale-[0.97] ${
              current ? "bg-surface-3 text-foreground" : "text-body"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function SearchBox({ query }: { query: string }) {
  return (
    <form action="/search" role="search" className="relative">
      <label htmlFor="header-search" className="sr-only">Search books</label>
      <Glyph name="search" size={18} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" />
      <input
        // Keyed so the box shows the new words after a search from somewhere else on the page.
        key={query}
        id="header-search"
        type="search"
        name="q"
        defaultValue={query}
        placeholder="Search titles, authors or ISBN"
        autoComplete="off"
        required
        className="h-[46px] w-full rounded-[14px] border border-border bg-surface-2 pr-4 pl-11 text-[15px] text-foreground placeholder:text-muted"
      />
    </form>
  );
}

/** The search box in the header. On the results page it keeps the words that were searched for. */
export function HeaderSearch() {
  const path = usePathname();
  const params = useSearchParams();
  return <SearchBox query={path.startsWith("/search") ? (params.get("q") ?? "") : ""} />;
}

/** What is shown for the instant before the address is known. */
export function HeaderSearchFallback() {
  return <SearchBox query="" />;
}
