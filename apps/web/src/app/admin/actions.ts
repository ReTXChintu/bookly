"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { deleteSetting } from "@/lib/db";

// The settings a key row in the studio may remove; the same names saveSettingsAction saves.
const REMOVABLE = ["google_api_key", "anthropic_api_key", "nyt_api_key", "hardcover_token", "reddit_client_id", "reddit_client_secret"];

/** Settings › API keys: remove a key, or both halves of a pair (Reddit's client ID and secret) at once. */
export async function removeKeysAction(form: FormData): Promise<void> {
  await requireUser();
  const keys = form.getAll("key").filter((k): k is string => typeof k === "string" && REMOVABLE.includes(k));
  for (const key of keys) deleteSetting(key);
  redirect(keys.length ? `/admin/settings?removed=${keys.join(",")}` : "/admin/settings");
}
