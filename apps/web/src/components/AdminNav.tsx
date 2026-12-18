"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin/narration", label: "Narration" },
  { href: "/admin/books", label: "Books" },
  { href: "/admin/settings", label: "Settings" },
];

/** The admin area's sections; the one being looked at is marked. */
export function AdminNav() {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="flex gap-1">
      {LINKS.map(({ href, label }) => {
        const current = path.startsWith(href);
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
