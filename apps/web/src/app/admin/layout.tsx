import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { AdminNav } from "@/components/AdminNav";
import { Icon } from "@/components/Icon";
import { requireUser } from "@/lib/auth";

/** The admin area: uploads, narration and settings, apart from the reading app. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return (
    <>
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-border bg-surface px-4 py-3.5 md:px-8">
        <Link href="/admin/narration" className="flex items-center gap-2 font-reading text-2xl font-semibold text-foreground">
          <Icon name="logo" size={26} className="text-accent" />
          Bookly
          <span className="pill self-center font-sans text-xs">Admin</span>
        </Link>
        <div className="max-md:order-3 max-md:basis-full">
          <AdminNav />
        </div>
        <Link
          href="/"
          className="flex h-11 items-center gap-2 rounded-xl px-2.5 text-[15px] font-semibold text-muted transition hover:bg-surface-2 hover:text-foreground md:ml-auto max-md:ml-auto"
        >
          <Icon name="back" size={20} />
          Back to reading
        </Link>
        <form action={logoutAction}>
          <button
            type="submit"
            className="flex h-11 items-center gap-2 rounded-xl px-2.5 text-[15px] font-semibold text-muted transition hover:bg-surface-2 hover:text-foreground"
          >
            <Icon name="signout" size={20} />
            <span className="max-sm:sr-only">Sign out</span>
          </button>
        </form>
      </header>
      <main className="flex flex-1 flex-col px-4 pt-6 pb-12 md:px-8 md:pt-7">{children}</main>
    </>
  );
}
