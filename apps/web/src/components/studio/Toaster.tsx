"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { SIcon } from "./Icons";

type Kind = "ok" | "danger" | "info";
type Toast = { id: number; text: string; kind: Kind; undo?: () => void; leaving: boolean };
type Push = (text: string, opts?: { kind?: Kind; undo?: () => void }) => void;

const ToastContext = createContext<Push>(() => undefined);

export function useToast(): Push {
  return useContext(ToastContext);
}

/** Toasts slide up from the bottom and leave after about three seconds (six with Undo). */
export function Toaster({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const timers = useRef<number[]>([]);

  const drop = useCallback((id: number) => {
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    timers.current.push(window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 300));
  }, []);

  const push = useCallback<Push>(
    (text, opts = {}) => {
      const id = ++next.current;
      setToasts((list) => [...list.filter((t) => !t.leaving).slice(-2), { id, text, kind: opts.kind ?? "ok", undo: opts.undo, leaving: false }]);
      timers.current.push(window.setTimeout(() => drop(id), opts.undo ? 6000 : 3200));
    },
    [drop],
  );

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((t) => clearTimeout(t));
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="sx-toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`sx-toast sx-k-${t.kind} ${t.leaving ? "sx-leaving" : ""}`}>
            <span className="sx-ti">
              <SIcon name={t.kind === "danger" ? "alert" : t.kind === "info" ? "info" : "check"} strokeWidth={2.2} />
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>{t.text}</span>
            {t.undo ? (
              <button
                type="button"
                className="sx-undo"
                onClick={() => {
                  t.undo?.();
                  drop(t.id);
                }}
              >
                Undo
              </button>
            ) : null}
            <button type="button" className="sx-x" aria-label="Dismiss" onClick={() => drop(t.id)}>
              <SIcon name="close" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** Shows a message passed back in the address (after a form was sent) as a toast, once. */
export function FlashToast({ text, kind = "ok" }: { text?: string; kind?: Kind }) {
  const push = useToast();
  const shown = useRef(false);
  useEffect(() => {
    if (!text || shown.current) return;
    shown.current = true;
    push(text, { kind });
  }, [text, kind, push]);
  return null;
}
