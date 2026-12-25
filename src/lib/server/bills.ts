import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { io } from "next/cache";
import { fairPicks, pickableItems, snapshotAssignments, unseen, withFriendPicks, type FriendPicks, type Picks } from "@/lib/picks";
import type { SharedBill, Snapshot } from "@/lib/shared";

/**
 * Shared bills live in Supabase. Only this server module talks to those tables,
 * with the secret key; the browser never gets database credentials. A bill's
 * random slug is the capability to read it and tick payments, its edit token
 * the capability to change it.
 */
let client: SupabaseClient | null = null;

export class NotConfiguredError extends Error {}

export function db() {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new NotConfiguredError("SUPABASE_URL and SUPABASE_SECRET_KEY must be set");
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function sameHash(a: string, b: string) {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Save a bill for sharing. `paid` carries over ticks made before the link existed. */
export async function createBill(snapshot: Snapshot, paid: string[] = []) {
  const slug = randomBytes(16).toString("base64url"); // 22 chars, 128 bits
  const editToken = randomBytes(32).toString("base64url");
  const { data, error } = await db()
    .from("shared_bills")
    .insert({ slug, edit_token_hash: sha256(editToken), snapshot })
    .select("id")
    .single<{ id: number }>();
  if (error) throw error;

  const ids = new Set(snapshot.people.map((p) => p.id));
  const carried = [...new Set(paid)].filter((p) => ids.has(p));
  if (carried.length) {
    const { error: payError } = await db()
      .from("shared_bill_payments")
      .insert(carried.map((person_id) => ({ bill_id: data.id, person_id })));
    if (payError) console.error("createBill: carrying over payments failed", payError.message);
  }

  // Housekeeping: drop bills past their 90 days. Failure here doesn't matter.
  void db().from("shared_bills").delete().lt("expires_at", new Date().toISOString()).then(() => undefined);

  return { slug, editToken };
}

type Row = {
  id: number;
  revision: number;
  edit_token_hash: string;
  snapshot: Snapshot;
  shared_bill_payments: { person_id: string }[];
  shared_bill_picks: { person_id: string; picks: Picks; picked_at: string }[];
};

async function findBill(slug: string): Promise<Row | null> {
  // Reads the clock for the expiry check: tell Next this is request-time IO.
  await io();
  const { data, error } = await db()
    .from("shared_bills")
    .select("id, revision, edit_token_hash, snapshot, shared_bill_payments(person_id), shared_bill_picks(person_id, picks, picked_at)")
    .eq("slug", slug)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle<Row>();
  if (error) throw error;
  return data;
}

/** Another change to the same bill got in between; read it again and retry. */
const TRIES = 12;
const pause = () => new Promise((r) => setTimeout(r, 15 + Math.random() * 60));

const picksOf = (row: Row): FriendPicks[] =>
  row.shared_bill_picks.map((p) => ({ personId: p.person_id, at: p.picked_at, picks: p.picks }));

export async function getBill(slug: string): Promise<SharedBill | null> {
  const row = await findBill(slug);
  if (!row) return null;
  const ids = new Set(row.snapshot.people.map((p) => p.id));
  const picks = picksOf(row).filter((p) => ids.has(p.personId));
  return {
    snapshot: withFriendPicks(row.snapshot, picks),
    paid: row.shared_bill_payments.map((p) => p.person_id).filter((id) => ids.has(id)),
    picks,
  };
}

export type UpdateResult = "ok" | "not_found" | "forbidden" | "missed_picks";

export async function updateBill(slug: string, editToken: string, snapshot: Snapshot): Promise<UpdateResult> {
  for (let i = 0; i < TRIES; i++) {
    const row = await findBill(slug);
    if (!row) return "not_found";
    if (!sameHash(row.edit_token_hash, sha256(editToken))) return "forbidden";
    // Locking makes amounts final, so a pick that was accepted must be in them.
    if (snapshot.locked && pickableItems(row.snapshot) && unseen(picksOf(row), snapshot.people, snapshot.picksApplied).length > 0) {
      return "missed_picks";
    }
    const { data, error } = await db()
      .from("shared_bills")
      .update({ snapshot, updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("revision", row.revision)
      .select("id");
    if (error) throw error;
    if (data.length > 0) return "ok";
    await pause();
  }
  throw new Error("updateBill: too many simultaneous changes");
}

export type PaidResult = "ok" | "not_found" | "unknown_person";

export async function setPaid(slug: string, personId: string, paid: boolean): Promise<PaidResult> {
  const row = await findBill(slug);
  if (!row) return "not_found";
  if (!row.snapshot.people.some((p) => p.id === personId)) return "unknown_person";
  const table = db().from("shared_bill_payments");
  const { error } = paid
    ? await table.upsert({ bill_id: row.id, person_id: personId }, { onConflict: "bill_id,person_id", ignoreDuplicates: true })
    : await table.delete().eq("bill_id", row.id).eq("person_id", personId);
  if (error) throw error;
  return "ok";
}

/**
 * Save what one person had. Refused when the creator hasn't opened the bill for
 * picking, has locked it, or once that person is marked as paid: their amount
 * should then stay put. Whoever is saved first gets the last serving.
 */
export async function savePicks(
  slug: string,
  personId: string,
  picks: Picks,
  join: string[],
): Promise<(SharedBill & { short: string[] }) | "not_found" | "unknown_person" | "locked" | "closed" | "paid"> {
  for (let i = 0; i < TRIES; i++) {
    const row = await findBill(slug);
    if (!row) return "not_found";
    if (row.snapshot.locked) return "locked";
    const items = pickableItems(withFriendPicks(row.snapshot, picksOf(row)));
    if (!items) return "closed";
    if (!row.snapshot.people.some((p) => p.id === personId)) return "unknown_person";
    if (row.shared_bill_payments.some((p) => p.person_id === personId)) return "paid";
    const fair = fairPicks(items, snapshotAssignments(items), personId, picks, join);
    const { data, error } = await db().rpc("save_shared_picks", {
      p_bill_id: row.id,
      p_person_id: personId,
      p_picks: fair.picks,
      p_revision: row.revision,
    });
    if (error) throw error;
    if (data === true) {
      const bill = await getBill(slug);
      return bill ? { ...bill, short: fair.short } : "not_found";
    }
    await pause();
  }
  throw new Error("savePicks: too many simultaneous changes");
}
