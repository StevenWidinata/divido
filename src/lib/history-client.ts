import type { SupabaseClient } from "@supabase/supabase-js";
import type { HistoryPage } from "./history";
import type { Session } from "./session";
import { withPortions } from "./split";
import { ShareError, call } from "./shared-client";

/**
 * History without sign-up: the first time this browser saves a bill it gets an
 * anonymous Supabase Auth user. Its session lives in localStorage; each API
 * call sends the access token, and the server checks it.
 */
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const STORAGE_KEY = "divido-auth";

export const historyEnabled = Boolean(URL_ && KEY);

let clientPromise: Promise<SupabaseClient> | null = null;

function client() {
  clientPromise ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(URL_!, KEY!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: STORAGE_KEY },
    }),
  );
  return clientPromise;
}

/** Whether this browser already has a history, without loading the auth library. */
export function hasHistory() {
  if (!historyEnabled) return false;
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

let signingIn: Promise<string | null> | null = null;

async function token(create: boolean): Promise<string | null> {
  if (!historyEnabled) return null;
  const sb = await client();
  const { data } = await sb.auth.getSession();
  if (data.session) return data.session.access_token;
  if (!create) return null;
  // One sign-in at a time, even if several saves start together.
  signingIn ??= sb.auth
    .signInAnonymously()
    .then(({ data: d, error }) => (error ? null : (d.session?.access_token ?? null)))
    .finally(() => {
      signingIn = null;
    });
  return signingIn;
}

/**
 * After a 401: try a fresh access token first. Only when Auth itself says the
 * session is dead (its user was removed) is it forgotten; a network hiccup
 * keeps it, so a bad moment never costs this browser its history.
 */
async function recover(): Promise<"retry" | "gone" | "keep"> {
  const sb = await client();
  const { data, error } = await sb.auth.refreshSession();
  if (!error && data.session) return "retry";
  const status = error && "status" in error ? (error.status as number | undefined) : undefined;
  if (status && status >= 400 && status < 500) {
    await sb.auth.signOut({ scope: "local" }).catch(() => undefined);
    return "gone";
  }
  return "keep";
}

async function authed<T>(path: string, init: RequestInit, create: boolean): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = await token(create);
    if (!t) return null;
    try {
      return await call<T>(path, { ...init, headers: { ...init.headers, authorization: `Bearer ${t}` } });
    } catch (e) {
      if (!(e instanceof ShareError) || e.status !== 401 || attempt > 0) throw e;
      const next = await recover();
      if (next === "keep" || (next === "gone" && !create)) return null;
    }
  }
  return null;
}

export function saveHistory(session: Session) {
  return authed<void>(
    `/api/history/${session.id}`,
    { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ session }) },
    true,
  );
}

export function listHistory(cursor: string | null) {
  return authed<HistoryPage>(`/api/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, {}, false);
}

export async function loadHistory(id: string) {
  const r = await authed<{ session: Session }>(`/api/history/${id}`, {}, false);
  return r?.session ? withPortions(r.session) : null;
}

export function deleteHistory(id: string) {
  return authed<void>(`/api/history/${id}`, { method: "DELETE" }, false);
}
