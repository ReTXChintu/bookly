"use client";

import { useFormStatus } from "react-dom";

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & { pendingLabel?: string };

/**
 * A submit button that disables itself and changes its label while the form is being sent. In a
 * form with several named buttons, only the one that was pressed changes its label.
 */
export function SubmitButton({ children, pendingLabel, className = "btn", ...props }: Props) {
  const { pending, data } = useFormStatus();
  const pressed = !props.name || !data || data.get(props.name) === String(props.value ?? "");
  return (
    <button type="submit" {...props} disabled={pending || props.disabled} className={className}>
      {pending && pendingLabel && pressed ? pendingLabel : children}
    </button>
  );
}
