"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon } from "@/components/Icon";

const LINKS = [
  { href: "/", label: "Shelves", on: (path: string) => path === "/" },
  { href: "/search", label: "Search", on: (path: string) => path.startsWith("/search") },
  { href: "/narration", label: "Narration", on: (path: string) => path.startsWith("/narration") },
  { href: "/admin", label: "Admin", on: (path: string) => path.startsWith("/admin") },
];

/** The main sections of the app; the one being looked at is marked. */
export function MainNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-1">
      {LINKS.map(({ href, label, on }) => {
        const current = on(path);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={`flex min-h-10 items-center rounded-[10px] px-3.5 text-[15px] font-semibold transition ${
              current ? "bg-surface-2 text-foreground" : "text-muted hover:text-foreground"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

const SEARCH_BOX = "flex h-11 items-center rounded-xl border border-border bg-surface-2 pr-3.5 pl-0.5 text-muted focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent";

function SearchBox({ query }: { query: string }) {
  return (
    <form action="/search" role="search" className={SEARCH_BOX}>
      <button type="submit" aria-label="Search" className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] hover:text-foreground">
        <Icon name="search" size={20} />
      </button>
      <input
        // Keyed so the box shows the new words after a search from somewhere else on the page.
        key={query}
        type="search"
        name="q"
        defaultValue={query}
        placeholder="Search by title, author or ISBN"
        aria-label="Search books"
        required
        className="h-10 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted md:text-[15px]"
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
