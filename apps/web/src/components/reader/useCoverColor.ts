"use client";

import { useEffect, useState } from "react";

// The redesign's cover colours, for a book whose own colour cannot be read from its picture.
const PALETTE = ["#e5c897", "#51b1d1", "#b11003", "#f3d4cb", "#304773", "#ea6c2e", "#a9a797", "#3e5893", "#ec2c10", "#f05905", "#8b4a35", "#18564a", "#a99bff"];
const STORE = "bookly-cover-colours";
const known = new Map<string, string>();
let loaded = false;

function remembered(): Map<string, string> {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    try {
      for (const [url, colour] of Object.entries(JSON.parse(localStorage.getItem(STORE) ?? "{}") as Record<string, string>)) known.set(url, colour);
    } catch {
      // Nothing kept, or private browsing.
    }
  }
  return known;
}

function remember(url: string, colour: string) {
  known.set(url, colour);
  try {
    const all = Object.fromEntries([...known].slice(-400));
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    // Full or private: kept for this visit only.
  }
}

/** A colour that belongs to a book even without its picture: picked from the palette by its title. */
export function fallbackColour(seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

/** The cover's most telling colour: the average of its more colourful pixels, brightened enough to glow. */
function sample(image: HTMLImageElement): string | undefined {
  const canvas = document.createElement("canvas");
  canvas.width = 24;
  canvas.height = 36;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return undefined;
  ctx.drawImage(image, 0, 0, 24, 36);
  const data = ctx.getImageData(0, 0, 24, 36).data;
  let r = 0, g = 0, b = 0, weight = 0;
  for (let i = 0; i < data.length; i += 4) {
    const max = Math.max(data[i], data[i + 1], data[i + 2]);
    const min = Math.min(data[i], data[i + 1], data[i + 2]);
    const w = 0.15 + (max - min) / 255; // colourful pixels count more than greys
    r += data[i] * w;
    g += data[i + 1] * w;
    b += data[i + 2] * w;
    weight += w;
  }
  if (!weight) return undefined;
  [r, g, b] = [r / weight, g / weight, b / weight];
  // A glow needs some light in it: lift very dark averages.
  const light = Math.max(r, g, b);
  const lift = light < 110 ? 110 / Math.max(1, light) : 1;
  const hex = (v: number) => Math.round(Math.min(255, v * lift)).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/**
 * The colour of a cover, for the glow behind it. Read from the picture when its host allows it
 * (Open Library's covers do), else a palette colour picked by `seed`. Kept in this browser.
 */
export function useCoverColor(url: string | undefined, seed: string): string {
  const [colour, setColour] = useState(() => fallbackColour(seed));
  useEffect(() => {
    if (!url) return;
    const kept = remembered().get(url);
    let cancelled = false;
    if (kept) {
      queueMicrotask(() => !cancelled && setColour(kept));
      return () => {
        cancelled = true;
      };
    }
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => {
      if (cancelled) return;
      try {
        const found = sample(image);
        if (found) {
          remember(url, found);
          setColour(found);
        }
      } catch {
        // The host does not allow reading the picture: the palette colour stays.
      }
    };
    image.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);
  return colour;
}
