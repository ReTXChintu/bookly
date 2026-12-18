import type { CSSProperties, ReactNode } from "react";

/** The reader screens' extra icons, drawn like the rest: 24 px grid, 1.8 px stroke, round ends. */
const PATHS = {
  // The Bookly mark of the redesign: an open book under a crescent moon.
  mark: (
    <>
      <path d="M2.5 8.2c3.2-1.1 6.3-.7 9.5 1.6 3.2-2.3 6.3-2.7 9.5-1.6v11.3c-3.2-1.1-6.3-.7-9.5 1.6-3.2-2.3-6.3-2.7-9.5-1.6z" />
      <path d="M12 9.8v11.3" />
      <path d="M13.6 2.2a2.9 2.9 0 1 0 3.3 4.2 2.3 2.3 0 0 1-3.3-4.2z" fill="currentColor" />
    </>
  ),
  thumbUp: (
    <>
      <path d="M7 10v11" />
      <path d="M15 5.9L14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8a2 2 0 0 1-1.9 1.4H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9z" />
    </>
  ),
  thumbDown: (
    <>
      <path d="M17 14V3" />
      <path d="M9 18.1L10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9z" />
    </>
  ),
  star: <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />,
  play: <path d="M7.5 4.5l13 7.5-13 7.5z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="6" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor" stroke="none" />
      <rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  back15: (
    <>
      <path d="M4 12a8 8 0 1 0 2.4-5.7" />
      <path d="M4 3.5v4.5h4.5" />
    </>
  ),
  fwd30: (
    <>
      <path d="M20 12a8 8 0 1 1-2.4-5.7" />
      <path d="M20 3.5v4.5h-4.5" />
    </>
  ),
  prev: <path d="M6 5v14M19 5.5v13L8.5 12z" />,
  next: <path d="M18 5v14M5 5.5v13L15.5 12z" />,
  left: <path d="M15 6l-6 6 6 6" />,
  right: <path d="M9 6l6 6-6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  out: <path d="M7 17L17 7M9 7h8v8" />,
  sliders: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  sparkle: (
    <>
      <path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </>
  ),
  headphones: (
    <>
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <path d="M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z" />
    </>
  ),
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  pages: <path d="M12 6.5C9.5 4.8 6.5 4.5 3.5 5.2v13.3c3-.7 6-.4 8.5 1.3 2.5-1.7 5.5-2 8.5-1.3V5.2c-3-.7-6-.4-8.5 1.3zM12 6.5v13.3" />,
  sync: <path d="M20 11a8 8 0 0 0-14.3-4.5M4 4v3.5h3.5M4 13a8 8 0 0 0 14.3 4.5M20 20v-3.5h-3.5" />,
  signout: <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9" />,
  plus: <path d="M12 5v14M5 12h14" />,
  type: <path d="M4 7V5h16v2M9 19h6M12 5v14" />,
} satisfies Record<string, ReactNode>;

export type GlyphName = keyof typeof PATHS;

export function Glyph({
  name,
  size = 20,
  className = "",
  fill = "none",
  strokeWidth = 1.8,
  style,
}: {
  name: GlyphName;
  size?: number;
  className?: string;
  fill?: string;
  strokeWidth?: number;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      style={style}
    >
      {PATHS[name]}
    </svg>
  );
}

/** The listening mark: four violet bars, moving while something plays. */
export function Equalizer({ on, height = 16, className = "" }: { on: boolean; height?: number; className?: string }) {
  return (
    <span aria-hidden="true" className={`eqv ${on ? "on" : ""} ${className}`} style={{ height }}>
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
