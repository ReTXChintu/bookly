import { redirect } from "next/navigation";
import { setupAction } from "@/app/actions";
import { AuthScreen } from "@/components/AuthScreen";
import { PasswordInput } from "@/components/PasswordInput";
import { SubmitButton } from "@/components/SubmitButton";
import { hasPassword } from "@/lib/auth";

const ERRORS: Record<string, string> = {
  short: "Use at least 8 characters.",
  mismatch: "The two passwords do not match.",
};

export default async function SetupPage({ searchParams }: PageProps<"/setup">) {
  if (hasPassword()) redirect("/login");
  const { error } = await searchParams;
  const message = typeof error === "string" ? ERRORS[error] : undefined;

  return (
    <AuthScreen title="Set up Bookly" intro="Choose the password you will sign in with. It is stored only on this computer.">
      <form action={setupAction} className="flex flex-col gap-[18px]">
        <div className="flex flex-col gap-2">
          <label htmlFor="password" className="label">Password</label>
          <PasswordInput id="password" name="password" size="lg" autoComplete="new-password" minLength={8} required autoFocus aria-describedby="password-hint" />
          <span id="password-hint" className="hint">At least 8 characters.</span>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="confirm" className="label">Password again</label>
          <PasswordInput id="confirm" name="confirm" size="lg" autoComplete="new-password" minLength={8} required />
        </div>
        <SubmitButton className="btn btn-primary h-[54px] rounded-[14px] text-[17px]" pendingLabel="Saving…">Create password</SubmitButton>
      </form>
      {message ? <p className="notice notice-danger" role="alert">{message}</p> : null}
    </AuthScreen>
  );
}
