"use client";

import { useState } from "react";
import type { StudioBook } from "@/lib/studio-shared";

/**
 * A book's cover at a fixed size, with the inner line and deep shadow of the design. Without a
 * picture (or when it fails to load) the title is set on a block of the book's colour.
 */
export function SCover({ book, w, h, sm, typo = "", typoStyle }: { book: Pick<StudioBook, "title" | "coverUrl" | "color">; w: number; h: number; sm?: boolean; typo?: "" | "sx-mid" | "sx-big"; typoStyle?: React.CSSProperties }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`sx-cv ${sm ? "sx-sm" : ""}`} style={{ width: w, height: h, background: book.color }}>
      {book.coverUrl && !broken ? (
        // Covers come from several hosts at small fixed sizes, so the image optimiser adds nothing.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={book.coverUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          // Open Library answers a missing cover with a 1×1 picture.
          onLoad={(e) => e.currentTarget.naturalWidth < 2 && setBroken(true)}
        />
      ) : (
        <span className={`sx-typo ${typo}`} style={typoStyle}>
          {book.title}
        </span>
      )}
    </span>
  );
}

/** The soft light in the cover's colour behind a hero cover. */
export function Glow({ color }: { color: string }) {
  return <span className="sx-glow" aria-hidden="true" style={{ background: `radial-gradient(closest-side, ${color}, transparent)` }} />;
}
