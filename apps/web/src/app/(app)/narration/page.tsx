import { redirect } from "next/navigation";

/** Narration moved into Admin; older bookmarks still find it. */
export default function NarrationMoved() {
  redirect("/admin/narration");
}
