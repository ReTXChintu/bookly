"use server";

import { clearHidden, setFeedback } from "@/lib/suggestions";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkPassword, endSession, hasPassword, requireUser, setPassword, startSession } from "@/lib/auth";
import { loadBook, removeFromShelf, setMyRating, setNotes, setProgress, setStatus, getShelfEntry } from "@/lib/books";
import { cancelJob, DEFAULT_VOICE, deleteAudio, isVoice, moveJob, pauseJob, queueFromEpub, renarrate, resumeJob } from "@/lib/audio";
import { queueArchiveUpload, queueFreeEdition } from "@/lib/narration";
import { deleteSetting, setSetting } from "@/lib/db";
import { digestErrorMessage, generateDigest } from "@/lib/digest";
import { disconnectPlay, syncPlay } from "@/lib/play";
import type { ShelfStatus } from "@/lib/types";

const MIN_PASSWORD = 8;
const STATUSES: ShelfStatus[] = ["want", "reading", "read", "library"];

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

// --- sign-in ---------------------------------------------------------------

export async function setupAction(form: FormData): Promise<void> {
  if (hasPassword()) redirect("/login");
  const password = text(form, "password");
  if (password.length < MIN_PASSWORD) redirect("/setup?error=short");
  if (password !== text(form, "confirm")) redirect("/setup?error=mismatch");
  setPassword(password);
  await startSession();
  redirect("/");
}

export async function loginAction(form: FormData): Promise<void> {
  if (!checkPassword(text(form, "password"))) {
    await new Promise((resolve) => setTimeout(resolve, 600)); // slows down guessing
    redirect("/login?error=1");
  }
  await startSession();
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/login");
}

export async function changePasswordAction(form: FormData): Promise<void> {
  await requireUser();
  if (!checkPassword(text(form, "current"))) redirect("/admin/settings?password=wrong");
  const next = text(form, "next");
  if (next.length < MIN_PASSWORD) redirect("/admin/settings?password=short");
  setPassword(next);
  await startSession();
  redirect("/admin/settings?password=changed");
}

// --- shelves ---------------------------------------------------------------

export async function shelfAction(form: FormData): Promise<void> {
  await requireUser();
  const bookId = text(form, "bookId");
  const intent = text(form, "intent");
  const book = await loadBook(bookId);
  if (!book) return;

  if (intent === "remove") {
    removeFromShelf(bookId);
  } else if (intent === "status") {
    const status = text(form, "status") as ShelfStatus;
    if (STATUSES.includes(status)) setStatus(bookId, status);
  } else if (getShelfEntry(bookId)) {
    if (intent === "rating") {
      const rating = Number(text(form, "rating"));
      setMyRating(bookId, rating >= 1 && rating <= 5 ? rating : undefined);
    } else if (intent === "notes") {
      setNotes(bookId, text(form, "notes"));
    } else if (intent === "progress") {
      const percent = Number(text(form, "percent"));
      if (Number.isFinite(percent)) setProgress(bookId, percent / 100);
    }
  }
  revalidatePath(`/book/${bookId}`);
  revalidatePath("/");
}

// --- audiobook ---------------------------------------------------------------

export async function audioAction(form: FormData): Promise<void> {
  await requireUser();
  const bookId = text(form, "bookId");
  try {
    const intent = text(form, "intent");
    const voice = text(form, "model");
    if (intent === "cancel") await cancelJob(bookId);
    else if (intent === "delete") await deleteAudio(bookId);
    else if (intent === "renarrate") renarrate(bookId, isVoice(voice) ? voice : DEFAULT_VOICE);
  } catch {
    // The narration machine could not be reached; the page shows the unchanged state.
  }
  revalidatePath(`/book/${bookId}`);
  revalidatePath(`/admin/books/${bookId}`);
  revalidatePath("/admin/narration");
}

// --- review digest -----------------------------------------------------------

export async function digestAction(bookId: string): Promise<{ error?: string }> {
  await requireUser();
  const book = await loadBook(bookId);
  if (!book) return { error: "Book not found." };
  try {
    await generateDigest(book);
  } catch (error) {
    return { error: digestErrorMessage(error) };
  }
  revalidatePath(`/book/${bookId}`);
  return {};
}

// --- admin -----------------------------------------------------------------

/**
 * Saves the fields that were filled in; an empty secret field keeps the stored value. A "remove"
 * button deletes its key instead. Settings is told which keys changed, to confirm them in place.
 */
export async function saveSettingsAction(form: FormData): Promise<void> {
  await requireUser();
  // A book's opinions record which review keys they were gathered with, so a changed key refetches them on the next visit.
  const keys = ["google_client_id", "google_client_secret", "google_api_key", "anthropic_api_key", "tts_host", "nyt_api_key", "hardcover_token", "reddit_client_id", "reddit_client_secret"];
  const remove = text(form, "remove");
  if (keys.includes(remove)) {
    deleteSetting(remove);
    redirect(`/admin/settings?removed=${remove}#${remove}`);
  }
  const saved: string[] = [];
  for (const key of keys) {
    if (!form.has(key)) continue;
    const value = text(form, key).trim();
    if (value) {
      setSetting(key, value);
      saved.push(key);
    }
  }
  redirect(saved.length ? `/admin/settings?saved=${saved.join(",")}#${saved[0]}` : "/admin/settings");
}

/** From the shelves (`back` is "/") it stays there; from Settings it reports how the sync went. */
export async function syncPlayAction(form?: FormData): Promise<void> {
  await requireUser();
  const fromShelves = form ? text(form, "back") === "/" : false;
  let outcome = "done";
  try {
    await syncPlay();
  } catch {
    outcome = "failed"; // the reason is in the sync log shown on the page
  }
  revalidatePath("/");
  if (!fromShelves) redirect(`/admin/settings?sync=${outcome}`);
}

export async function disconnectPlayAction(): Promise<void> {
  await requireUser();
  disconnectPlay();
  redirect("/admin/settings");
}

// --- training the feed ------------------------------------------------------------

/** "Not interested", "More like this", or taking either back; also "show every hidden book again". */
export async function feedbackAction(form: FormData): Promise<void> {
  await requireUser();
  const intent = text(form, "intent");
  if (intent === "clear-hidden") {
    clearHidden();
  } else {
    const bookId = text(form, "bookId");
    if (bookId) await setFeedback(bookId, intent === "hide" || intent === "more" ? intent : undefined);
  }
  revalidatePath("/");
}

// --- narration control ---------------------------------------------------------------

/** The Narration page's buttons: narrate (an upload, a free edition or an Internet Archive upload), pause, resume, move, cancel. */
export async function narrationAction(form: FormData): Promise<void> {
  await requireUser();
  const bookId = text(form, "bookId");
  const intent = text(form, "intent");
  const voice = text(form, "model");
  const model = isVoice(voice) ? voice : DEFAULT_VOICE;
  let problem = "";
  try {
    if (intent === "narrate-free") await queueFreeEdition(bookId, model);
    else if (intent === "narrate-archive") await queueArchiveUpload(bookId, text(form, "item"), model);
    else if (intent === "narrate-upload") queueFromEpub(bookId, model);
    else if (intent === "pause") await pauseJob(bookId);
    else if (intent === "resume") resumeJob(bookId);
    else if (intent === "up") moveJob(bookId, -1);
    else if (intent === "down") moveJob(bookId, 1);
    else if (intent === "cancel") await cancelJob(bookId);
  } catch (error) {
    problem = error instanceof Error ? error.message : "That did not work.";
  }
  revalidatePath("/admin/narration");
  revalidatePath(`/admin/books/${bookId}`);
  revalidatePath(`/book/${bookId}`);
  if (problem) redirect(`/admin/narration?problem=${encodeURIComponent(problem)}`);
}
