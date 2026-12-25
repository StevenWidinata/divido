import type { Picks } from "./picks";
import type { SharedBill, Snapshot } from "./shared";

export class ShareError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function call<T>(input: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(input, { ...init, cache: "no-store" });
  } catch {
    throw new ShareError("Tidak tersambung ke internet.", 0);
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // empty or non-JSON body
  }
  if (!res.ok) {
    const msg =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : "Gagal menghubungi server.";
    throw new ShareError(msg, res.status);
  }
  return data as T;
}

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

export function createShare(snapshot: Snapshot, paid: string[] = []) {
  return call<{ slug: string; editToken: string }>("/api/bills", json({ snapshot, paid }));
}

export function updateShare(share: { slug: string; editToken: string }, snapshot: Snapshot) {
  return call<void>(`/api/bills/${share.slug}`, {
    ...json({ snapshot }, { "x-edit-token": share.editToken }),
    method: "PUT",
  });
}

export function fetchShared(slug: string) {
  return call<SharedBill>(`/api/bills/${slug}`);
}

export function markPaid(slug: string, personId: string, paid: boolean) {
  return call<void>(`/api/bills/${slug}/paid`, json({ personId, paid }));
}

/**
 * Save everything one person picked; returns the bill with the new amounts, and
 * in `short` the items there weren't enough servings of. `join` lists items that
 * are all taken but that this person wants to share anyway.
 */
export function savePicks(slug: string, personId: string, picks: Picks, join: string[]) {
  return call<SharedBill & { short: string[] }>(`/api/bills/${slug}/picks`, json({ personId, picks, join }));
}

export function shareUrl(slug: string) {
  return `${window.location.origin}/b/${slug}`;
}
