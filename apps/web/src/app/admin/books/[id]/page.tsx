import { redirect } from "next/navigation";

/** Old links to one book's admin page open that book in the Library, passing on any upload message. */
export default async function OldBookPage({ params, searchParams }: PageProps<"/admin/books/[id]">) {
  const { id } = await params;
  const query = new URLSearchParams({ book: decodeURIComponent(id) });
  for (const [key, value] of Object.entries(await searchParams)) if ((key === "audio" || key === "manga") && typeof value === "string") query.set(key, value);
  redirect(`/admin/library?${query}`);
}
