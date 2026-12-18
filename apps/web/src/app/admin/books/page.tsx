import { redirect } from "next/navigation";

/** The old Books page is now the studio's Library tab. */
export default function OldBooksPage() {
  redirect("/admin/library");
}
