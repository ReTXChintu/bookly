"use client";

import { useFormStatus } from "react-dom";

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & { pendingLabel?: string };

/** A submit button that disables itself and changes its label while the form is being sent. */
export function SubmitButton({ children, pendingLabel, className = "btn", ...props }: Props) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" {...props} disabled={pending || props.disabled} className={className}>
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
