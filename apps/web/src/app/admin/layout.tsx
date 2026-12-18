import "@/components/studio/studio.css";
import { StudioShell } from "@/components/studio/StudioShell";
import { requireUser } from "@/lib/auth";
import { libraryCount, narratorState, pipelineCount } from "@/lib/studio";

export const metadata = { title: "Bookly Studio" };

/** The narration studio (Admin): Narrate, Library and Settings, apart from the reading app. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return <StudioShell initial={{ narrator: narratorState(), pipeline: pipelineCount(), library: libraryCount() }}>{children}</StudioShell>;
}
