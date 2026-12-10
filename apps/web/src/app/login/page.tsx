import { APP_VERSION } from "@/lib/version";
import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions";
import { AuthScreen } from "@/components/AuthScreen";
import { PasswordInput } from "@/components/PasswordInput";
import { SubmitButton } from "@/components/SubmitButton";
import { hasPassword, isSignedIn } from "@/lib/auth";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (!hasPassword()) redirect("/setup");
  if (await isSignedIn()) redirect("/");
  const { error } = await searchParams;

  return (
    <AuthScreen title="Sign in" intro={`One reader, one password. There is no sign-up. Bookly ${APP_VERSION === "dev" ? "development build" : `v${APP_VERSION}`}.`}>
      <form action={loginAction} className="flex flex-col gap-[18px]">
        <div className="flex flex-col gap-2">
          <label htmlFor="password" className="label">Password</label>
          <PasswordInput id="password" name="password" size="lg" autoComplete="current-password" required autoFocus />
        </div>
        <SubmitButton className="btn btn-primary h-[54px] rounded-[14px] text-[17px]" pendingLabel="Signing in…">Sign in</SubmitButton>
      </form>
      {error ? (
        <p className="notice notice-danger" role="alert">That password is not right. Check it and try again.</p>
      ) : null}
    </AuthScreen>
  );
}
