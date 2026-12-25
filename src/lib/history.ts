import { z } from "zod/v4";
import { billTotals } from "./bill";
import type { Session } from "./session";
import { computeSplit, withPortions } from "./split";

/**
 * Bill history. The browser sends its whole session; the server checks it
 * against this schema and works out each person's share itself, so the amounts
 * in history never depend on numbers the browser claims.
 */
const money = z.number().finite().min(-1e12).max(1e12);
const id = z.string().min(1).max(64);

export const BILL_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SessionSchema = z.object({
  id: z.string().regex(BILL_ID_RE),
  bill: z.object({
    merchant: z.string().max(120).nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    items: z
      .array(z.object({ id, name: z.string().max(120), quantity: z.number().min(0).max(10000), lineTotal: money }))
      .max(150),
    charges: z
      .array(
        z.object({
          id,
          label: z.string().max(80),
          kind: z.enum(["tax", "service", "other", "discount", "rounding"]),
          amount: money,
        }),
      )
      .max(30),
    printedTotal: money.nullable(),
    pricesIncludeTax: z.boolean(),
    notes: z.array(z.string().max(300)).max(20),
    scannedAt: z.iso.datetime({ offset: true }),
  }),
  people: z.array(z.object({ id, name: z.string().max(40) })).min(1).max(30),
  mode: z.enum(["equal", "items"]),
  assignments: z.record(id, z.array(id).max(200)).refine((a) => Object.keys(a).length <= 150),
  portions: z.boolean().optional(),
  payerId: id.nullable(),
  roundTo: z.union([z.literal(0), z.literal(100), z.literal(500), z.literal(1000)]),
  share: z
    .object({ slug: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/), editToken: z.string().regex(/^[A-Za-z0-9_-]{40,64}$/) })
    .nullable()
    .optional(),
  paid: z.array(id).max(30).optional(),
  friendsPick: z.boolean().optional(),
  locked: z.boolean().optional(),
  picksApplied: z
    .record(id, z.string().max(40))
    .refine((a) => Object.keys(a).length <= 60)
    .optional(),
});

export const SaveBody = z.object({ session: SessionSchema });

/** One person's part of a saved bill. */
export type HistoryPerson = { id: string; name: string; amount: number };

/** A bill as the history list shows it. */
export type HistoryEntry = {
  id: string;
  merchant: string | null;
  currency: string;
  total: number;
  scannedAt: string;
  payerId: string | null;
  people: HistoryPerson[];
  paid: string[];
  outstanding: number;
  shared: boolean;
};

/** What one friend still has to transfer, added up over all bills. */
export type Owed = { name: string; amount: number; bills: number; currency: string };

export type HistoryPage = {
  entries: HistoryEntry[];
  next: string | null;
  /** first page only: what friends still owe, and on how many bills */
  owed: { friends: Owed[]; openBills: number } | null;
};

/** The columns the server stores for a bill, worked out from the session. */
export function summarize(session: Session) {
  const split = computeSplit({
    bill: session.bill,
    people: session.people,
    mode: session.mode,
    // A tab opened before servings existed still sends the old form.
    assignments: withPortions(session).assignments,
    roundTo: session.roundTo,
  });
  const people: HistoryPerson[] = split.shares.map((s) => ({
    id: s.person.id,
    name: s.person.name.trim() || "Teman",
    amount: s.amount,
  }));
  const ids = new Set(people.map((p) => p.id));
  return {
    merchant: session.bill.merchant?.trim() || null,
    currency: session.bill.currency,
    total: billTotals(session.bill).payable,
    scannedAt: session.bill.scannedAt,
    payerId: session.payerId && ids.has(session.payerId) ? session.payerId : null,
    people,
    paid: [...new Set((session.paid ?? []).filter((p) => ids.has(p)))],
  };
}

/** Names Divido gives by default ("Orang 2") say nothing about who it was. */
export const isPlaceholderName = (name: string) => /^orang \d+$/i.test(name.trim());

/** Who hasn't transferred yet on one bill. */
export function unpaid(e: Pick<HistoryEntry, "people" | "paid" | "payerId">) {
  return e.people.filter((p) => p.id !== e.payerId && !e.paid.includes(p.id) && p.amount > 0);
}

/** Name of the summary line for people who were never named. */
export const UNNAMED = "Tanpa nama";

/**
 * Add up what each friend still owes across bills. The same name on different
 * bills is taken to be the same friend. Placeholder names ("Orang 2") are not
 * matched across bills; they share one line at the end. Largest debt first.
 */
export function owedByFriend(entries: Pick<HistoryEntry, "people" | "paid" | "payerId" | "currency">[]): Owed[] {
  const map = new Map<string, Owed>();
  const unnamed = new Map<string, Owed>();
  for (const e of entries) {
    const counted = new Set<string>();
    for (const p of unpaid(e)) {
      const placeholder = isPlaceholderName(p.name);
      const target = placeholder ? unnamed : map;
      const key = placeholder ? e.currency : `${e.currency}:${p.name.trim().toLocaleLowerCase("id-ID")}`;
      const o = target.get(key);
      if (o) {
        o.amount += p.amount;
        // two unnamed people on one bill are still one bill
        if (!counted.has(`${placeholder}:${key}`)) o.bills += 1;
      } else {
        target.set(key, { name: placeholder ? UNNAMED : p.name.trim(), amount: p.amount, bills: 1, currency: e.currency });
      }
      counted.add(`${placeholder}:${key}`);
    }
  }
  const named = [...map.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  return [...named, ...unnamed.values()];
}
