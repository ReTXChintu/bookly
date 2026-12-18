"use client";

/** The studio's calls to its JSON endpoints under /admin/api. Errors come back as thrown Errors with a plain message. */
export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { cache: "no-store", signal });
  const data = (await res.json().catch(() => ({ ok: false, error: `The server answered ${res.status}.` }))) as T & { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) throw new Error(data.error ?? `The server answered ${res.status}.`);
  return data;
}

export async function postJson<T>(url: string, payload: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), cache: "no-store" });
  const data = (await res.json().catch(() => ({ ok: false, error: `The server answered ${res.status}.` }))) as T & { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) throw new Error(data.error ?? `The server answered ${res.status}.`);
  return data;
}

/** A file upload with real progress (fetch cannot report upload progress). */
export function uploadWithProgress<T>(url: string, form: FormData, onProgress: (fraction: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      const data = (xhr.response ?? {}) as T & { ok?: boolean; error?: string };
      if (xhr.status >= 400 || data.ok === false) reject(new Error(data.error ?? `The server answered ${xhr.status}.`));
      else resolve(data);
    };
    xhr.onerror = () => reject(new Error("The upload was interrupted. Check the connection and try again."));
    xhr.send(form);
  });
}

export function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
