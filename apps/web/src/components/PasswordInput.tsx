"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "size"> & {
  /** "lg" is the 52 px field on the sign-in screens; the default is the 48 px field used in forms. */
  size?: "md" | "lg";
  /** API keys are shown in a fixed-width face once revealed. */
  mono?: boolean;
};

/** A secret field with a 44 px eye button that shows or hides what was typed. */
export function PasswordInput({ className = "", size = "md", mono = false, ...props }: Props) {
  const [visible, setVisible] = useState(false);
  const large = size === "lg";
  return (
    <div className="relative flex min-w-0 flex-1">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={`field ${large ? "h-[52px] pr-14 pl-4 text-base md:text-base" : "pr-[52px]"} ${mono ? "font-mono text-sm md:text-sm" : ""} ${className}`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        className={`absolute grid h-11 w-11 place-items-center rounded-[10px] text-muted transition hover:bg-surface-2 hover:text-foreground ${large ? "top-1 right-1" : "top-0.5 right-0.5"}`}
      >
        <Icon name={visible ? "eyeOff" : "eye"} size={large ? 22 : 20} />
      </button>
    </div>
  );
}
