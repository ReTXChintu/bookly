"use client";

import { useCoverColor } from "@/components/reader/useCoverColor";

/** The soft light behind a hero cover, in the cover's own colour. */
export function CoverGlow({ url, seed, opacity, className = "hero-glow" }: { url?: string; seed: string; opacity?: number; className?: string }) {
  const colour = useCoverColor(url, seed);
  return <div aria-hidden="true" className={className} style={{ background: `radial-gradient(closest-side, ${colour}, ${colour} 38%, transparent)`, opacity }} />;
}
