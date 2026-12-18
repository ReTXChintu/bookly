"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

type Action = { label: string; run: () => void };
type Toast = { id: number; text: string; action?: Action; out: boolean };
type ToastFn = (text: string, action?: Action) => void;

const ToastContext = createContext<ToastFn>(() => undefined);

/** Short messages that slide up from the bottom and leave after about three seconds (five with a button). */
export function useToast(): ToastFn {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const drop = useCallback((id: number) => setToasts((list) => list.filter((toast) => toast.id !== id)), []);

  const toast = useCallback<ToastFn>(
    (text, action) => {
      const id = ++next.current;
      const stay = action ? 5200 : 2800;
      setToasts((list) => [...list, { id, text, action, out: false }].slice(-3));
      timers.current.push(
        setTimeout(() => setToasts((list) => list.map((t) => (t.id === id ? { ...t, out: true } : t))), stay),
        setTimeout(() => drop(id), stay + 400),
      );
    },
    [drop],
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed left-1/2 z-[60] flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col items-center gap-2"
        style={{ bottom: "calc(var(--mini-offset, 0px) + 24px)" }}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-center gap-2.5 rounded-[14px] border border-white/12 bg-surface-3 text-sm font-semibold text-foreground shadow-[0_18px_40px_-12px_rgba(0,0,0,.8)] ${
              t.action ? "pointer-events-auto py-2 pr-2 pl-[18px]" : "px-[18px] py-3"
            }`}
            style={{ animation: t.out ? "toast-out .4s ease forwards" : "toast-in .45s cubic-bezier(.2,.8,.2,1) backwards" }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
            {t.text}
            {t.action ? (
              <button
                type="button"
                onClick={() => {
                  drop(t.id);
                  t.action?.run();
                }}
                className="ml-1.5 min-h-9 rounded-full bg-accent px-3.5 text-[13px] font-extrabold text-accent-contrast transition hover:brightness-110 active:scale-[0.97]"
              >
                {t.action.label}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
