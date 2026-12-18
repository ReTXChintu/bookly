"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { SIcon } from "../Icons";

/** A submit button that shows it is working while its form is sent. */
export function Submit({ children, pending, className = "sx-btn", name, value, disabled, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { pending?: string }) {
  const status = useFormStatus();
  const pressed = !name || !status.data || status.data.get(name) === String(value ?? "");
  return (
    <button type="submit" name={name} value={value} className={className} disabled={status.pending || disabled} {...rest}>
      {status.pending && pending && pressed ? pending : children}
    </button>
  );
}

/** A secret field with the eye button that shows or hides what was typed. */
export function SecretField({ id, name, label, placeholder, autoComplete = "off", value, onChange, describedBy }: { id: string; name: string; label: string; placeholder?: string; autoComplete?: string; value?: string; onChange?: (v: string) => void; describedBy?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="sx-secret">
      <label className="sx-fld" htmlFor={id}>
        <span className="sx-lbl">{label}</span>
      </label>
      <input
        id={id}
        name={name}
        className="sx-input sx-mono"
        style={{ fontSize: 14 }}
        type={shown ? "text" : "password"}
        placeholder={placeholder}
        autoComplete={autoComplete}
        spellCheck={false}
        aria-describedby={describedBy}
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      />
      <button type="button" className="sx-eye" aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} onClick={() => setShown((s) => !s)}>
        <SIcon name={shown ? "eyeOff" : "eye"} />
      </button>
    </div>
  );
}

/** A button that asks first: pressing it shows the question with a confirming submit button for the form around it. */
export function ConfirmSubmit({ label, question, confirm, pending, danger = true, formId }: { label: string; question: string; confirm: string; pending?: string; danger?: boolean; formId?: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className={`sx-btn sx-btn-sm ${danger ? "sx-btn-danger" : ""}`} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  return (
    <div className="sx-confirm" role="alert" style={{ width: "100%" }}>
      <span className="sx-q">{question}</span>
      {formId ? (
        <button type="submit" form={formId} className="sx-btn sx-btn-sm sx-btn-danger">
          {confirm}
        </button>
      ) : (
        <Submit className="sx-btn sx-btn-sm sx-btn-danger" pending={pending}>
          {confirm}
        </Submit>
      )}
      <button type="button" className="sx-btn sx-btn-sm" onClick={() => setAsking(false)}>
        Keep
      </button>
    </div>
  );
}

function strength(pw: string): number {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  if (pw.length > 0 && pw.length < 8) score = Math.min(score, 1);
  return score;
}

const COLORS = ["#FF7A6B", "#FF7A6B", "#F5B544", "#A99BFF", "#5FD3A0"];
const LABELS = ["Type a new password", "Weak", "Fair", "Good", "Strong"];

/** Current and new password, each with an eye button, and a strength meter for the new one. */
export function PasswordFields() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const score = strength(next);
  const segments = next ? Math.max(1, score) : 0;
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
        <SecretField id="current" name="current" label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} />
        <SecretField id="next" name="next" label="New password" autoComplete="new-password" value={next} onChange={setNext} describedBy="pw-strength" />
      </div>
      <div>
        <div className="sx-segbar" aria-hidden="true">
          {[0, 1, 2, 3].map((k) => (
            <span key={k} className={k < segments ? "sx-on" : ""} style={{ backgroundColor: k < segments ? COLORS[segments] : "#252A42" }} />
          ))}
        </div>
        <p id="pw-strength" style={{ marginTop: 8, font: "700 12px var(--font-manrope)", color: next ? COLORS[segments] : "#8C8AA3" }} aria-live="polite">
          Strength: {next ? LABELS[segments] : LABELS[0]}
        </p>
        <p className="sx-muted" style={{ marginTop: 2 }}>
          At least 8 characters. 12 or more with mixed case, a number and a symbol is strongest.
        </p>
      </div>
      <div>
        <Submit className="sx-btn sx-btn-gold" pending="Changing…" disabled={!current || next.length < 8 || score < 2}>
          <SIcon name="lock" />
          Change password
        </Submit>
      </div>
    </>
  );
}
