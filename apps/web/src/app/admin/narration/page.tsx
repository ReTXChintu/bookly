import { redirect } from "next/navigation";

/** The old Narration page is now the studio's Narrate tab. */
export default function OldNarrationPage() {
  redirect("/admin");
}
