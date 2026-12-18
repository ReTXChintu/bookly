import { redirect } from "next/navigation";

/** Settings links and older bookmarks land on the admin's main page, Narration. */
export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") query.set(key, value);
  // Messages from the Google sign-in and the settings forms belong to Settings.
  redirect(query.size ? `/admin/settings?${query}` : "/admin/narration");
}
