"use client";

import { useState } from "react";
import { fmtBytes } from "@/lib/studio-shared";
import { SIcon } from "./Icons";

/** What the book's text can be uploaded as: an EPUB, or a PDF (turned into text on the server). */
export const TEXT_ACCEPT = ".epub,.pdf,application/epub+zip,application/pdf";
const MAX_BYTES = 100 * 1024 * 1024;

export function textKind(file: File): "PDF" | "EPUB" | null {
  if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") return "PDF";
  if (/\.epub$/i.test(file.name) || file.type === "application/epub+zip") return "EPUB";
  return null;
}

export function textFileProblem(file: File): string | null {
  if (!textKind(file)) return "That isn’t an EPUB or a PDF. Choose a file ending in .epub or .pdf";
  if (file.size > MAX_BYTES) return "That file is larger than 100 MB.";
  return null;
}

export type DropStatus = { kind: "progress"; pct: number; text: string } | { kind: "working"; text: string } | { kind: "done"; text: string } | null;

/**
 * A dropzone for the book's text: drag an EPUB or PDF onto it, or click to choose one. Shows the
 * chosen file, upload progress, the server's work on it, and when it is saved.
 * `row` is the compact one at the top of the narrate flow, `big` the main option when nothing is
 * online, `panel` the Library drawer's.
 */
export function TextDrop({
  file,
  onFile,
  onProblem,
  variant,
  selected = false,
  disabled = false,
  label,
  eyebrow,
  title,
  hint,
  status = null,
}: {
  file: File | null;
  onFile: (file: File) => void;
  onProblem: (message: string) => void;
  variant: "row" | "big" | "panel";
  selected?: boolean;
  disabled?: boolean;
  label: string;
  eyebrow?: string;
  title: string;
  hint: string;
  status?: DropStatus;
}) {
  const [drag, setDrag] = useState(false);
  const busy = status?.kind === "progress" || status?.kind === "working";
  const done = status?.kind === "done";
  const off = disabled || busy;

  const pick = (f: File | undefined) => {
    if (!f || off) return;
    const problem = textFileProblem(f);
    if (problem) onProblem(problem);
    else onFile(f);
  };
  const kind = file ? textKind(file) : null;
  const cta = (
    <span className="sx-dz-cta" aria-hidden="true">
      {file || done ? "Choose another" : "Choose a file"}
    </span>
  );

  return (
    <label
      className={`sx-dz sx-dz-${variant} ${variant === "big" ? "sx-big" : ""} ${drag ? "sx-drag" : ""} ${selected ? "sx-sel" : ""} ${done ? "sx-dz-ok" : ""} ${busy ? "sx-dz-busy" : ""}`}
      onDragEnter={(e) => {
        e.preventDefault();
        if (!off) setDrag(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = off ? "none" : "copy";
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        pick(e.dataTransfer.files?.[0]);
      }}
    >
      <input
        type="file"
        accept={TEXT_ACCEPT}
        aria-label={label}
        disabled={off}
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <span className="sx-dzicon" aria-hidden="true">
        {done ? <SIcon name="check" strokeWidth={2.4} /> : busy ? <span className="sx-spinner" /> : <SIcon name="upload" />}
      </span>
      <span className="sx-dz-text">
        {eyebrow ? <span className="sx-src sx-s-ok">{eyebrow}</span> : null}
        <span className="sx-opt-title">{drag ? "Drop it here" : title}</span>
        {file ? (
          <span>
            <span className="sx-fchip">
              {kind ? <span className={`sx-kind ${kind === "PDF" ? "sx-kind-pdf" : ""}`}>{kind}</span> : null}
              <span className="sx-nm">{file.name}</span>
              <span className="sx-sz">{fmtBytes(file.size)}</span>
            </span>
          </span>
        ) : null}
        {status ? (
          <span className="sx-dz-status" role="status">
            <span className={done ? "sx-dz-oktext" : ""}>{status.kind === "progress" ? `${status.text} · ${status.pct}%` : status.text}</span>
            {status.kind === "progress" || status.kind === "working" ? (
              <span className={`sx-upbar ${status.kind === "working" ? "sx-upbar-flow" : ""}`} aria-hidden="true">
                <span style={{ width: status.kind === "progress" ? `${status.pct}%` : "100%" }} />
              </span>
            ) : null}
          </span>
        ) : null}
        <span className="sx-opt-meta2">{hint}</span>
        {!busy && variant !== "row" ? cta : null}
      </span>
      {!busy && variant === "row" ? cta : null}
    </label>
  );
}
