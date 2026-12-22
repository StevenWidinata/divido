import "server-only";
import { z } from "zod/v4";
import { db, sameHash, sha256 } from "./bills";
import { owedByFriend, summarize, type HistoryEntry, type HistoryPage, type HistoryPerson, type Owed } from "@/lib/history";
import type { Session } from "@/lib/session";

/**
 * Bill history storage. Every query is filtered by the user id the caller
 * verified from the request's JWT; nothing here trusts an id from the body
 * for ownership.
 */

export class UnknownUserError extends Error {}
export class HistoryFullError extends Error {}

const PAGE = 20;
/** Bills looked at for the "who still owes" summary. */
const OWED_SCAN = 500;

type Row = {
  id: string;
  merchant: string | null;
  currency: string;
  total: number | string;
  scanned_at: string;
  payer_id: string | null;
  people: HistoryPerson[];
  paid: string[];
  outstanding: number | string;
  shared_bill_id: number | null;
};

const LIST_COLUMNS = "id, merchant, currency, total, scanned_at, payer_id, people, paid, outstanding, shared_bill_id";

const toEntry = (r: Row): HistoryEntry => ({
  id: r.id,
  merchant: r.merchant,
  currency: r.currency,
  total: Number(r.total),
  scannedAt: r.scanned_at,
  payerId: r.payer_id,
  people: r.people,
  paid: r.paid,
  outstanding: Number(r.outstanding),
  shared: r.shared_bill_id !== null,
});

/** The shared bill a session's link points at, if its edit token really matches. */
async function linkedShare(share: Session["share"]) {
  if (!share) return null;
  const { data, error } = await db()
    .from("shared_bills")
    .select("id, edit_token_hash, shared_bill_payments(person_id)")
    .eq("slug", share.slug)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle<{ id: number; edit_token_hash: string; shared_bill_payments: { person_id: string }[] }>();
  if (error) throw error;
  if (!data || !sameHash(data.edit_token_hash, sha256(share.editToken))) return null;
  return { id: data.id, paid: data.shared_bill_payments.map((p) => p.person_id) };
}

/** Insert or update one bill of this user's history. */
export async function saveBill(userId: string, session: Session) {
  const s = summarize(session);
  const link = await linkedShare(session.share);
  const { error } = await db()
    .from("bills")
    .upsert(
      {
        user_id: userId,
        id: session.id,
        session,
        merchant: s.merchant,
        currency: s.currency,
        total: s.total,
        scanned_at: s.scannedAt,
        payer_id: s.payerId,
        people: s.people,
        // A shared link's own list wins: friends tick themselves there.
        paid: link ? link.paid : s.paid,
        shared_bill_id: link?.id ?? null,
      },
      { onConflict: "user_id,id" },
    );
  if (error) {
    // 23503: the anonymous user was deleted while its token was still valid.
    if (error.code === "23503") throw new UnknownUserError();
    // Raised by the bills_enforce_cap trigger.
    if (error.hint === "divido_history_full") throw new HistoryFullError();
    throw error;
  }
}

/** The saved session of one bill, to reopen it, with who has paid now. */
export async function loadBill(userId: string, id: string) {
  const { data, error } = await db()
    .from("bills")
    .select("session, paid")
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle<{ session: Session; paid: string[] }>();
  if (error) throw error;
  return data ? { ...data.session, paid: data.paid } : null;
}

export async function deleteBill(userId: string, id: string) {
  const { error } = await db().from("bills").delete().eq("user_id", userId).eq("id", id);
  if (error) throw error;
}

const Cursor = z.object({ t: z.iso.datetime({ offset: true }), id: z.uuid() });

export function encodeCursor(e: HistoryEntry) {
  return Buffer.from(JSON.stringify({ t: e.scannedAt, id: e.id })).toString("base64url");
}

export function decodeCursor(raw: string | null) {
  if (!raw) return null;
  if (raw.length > 200) return undefined;
  try {
    const parsed = Cursor.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** One page of history, newest receipt first; the first page also carries the owed summary. */
export async function listBills(userId: string, cursor: { t: string; id: string } | null): Promise<HistoryPage> {
  let q = db()
    .from("bills")
    .select(LIST_COLUMNS)
    .eq("user_id", userId)
    .order("scanned_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE + 1);
  if (cursor) {
    // Keyset pagination. Both values were validated as an ISO time and a UUID.
    const t = new Date(cursor.t).toISOString();
    q = q.or(`scanned_at.lt.${t},and(scanned_at.eq.${t},id.lt.${cursor.id})`);
  }
  const { data, error } = await q.returns<Row[]>();
  if (error) throw error;
  const entries = data.slice(0, PAGE).map(toEntry);
  const next = data.length > PAGE ? encodeCursor(entries[entries.length - 1]) : null;
  return { entries, next, owed: cursor ? null : await owed(userId) };
}

async function owed(userId: string): Promise<{ friends: Owed[]; openBills: number }> {
  const { data, error } = await db()
    .from("bills")
    .select("people, paid, payer_id, currency")
    .eq("user_id", userId)
    .gt("outstanding", 0)
    .order("scanned_at", { ascending: false })
    .limit(OWED_SCAN)
    .returns<{ people: HistoryPerson[]; paid: string[]; payer_id: string | null; currency: string }[]>();
  if (error) throw error;
  const friends = owedByFriend(data.map((r) => ({ people: r.people, paid: r.paid, payerId: r.payer_id, currency: r.currency })));
  return { friends, openBills: data.length };
}
