import { z } from "zod/v4";
import { billTotals } from "./bill";
import type { Session } from "./session";
import type { SplitResult } from "./split";

/**
 * What friends see when they open a shared link. Built in the creator's browser
 * from the session, validated on the server before it is stored.
 */
const money = z.number().finite().min(-1e12).max(1e12);

export const SnapshotSchema = z.object({
  v: z.literal(1),
  merchant: z.string().max(120).nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  scannedAt: z.string().max(40),
  total: money,
  mode: z.enum(["equal", "items"]),
  roundTo: z.number().int().min(0).max(1000),
  over: money,
  payerId: z.string().max(64).nullable(),
  transferInfo: z.string().max(80),
  people: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().min(1).max(40),
        amount: money,
        lines: z
          .array(
            z.object({
              name: z.string().max(120),
              /** position in `items`; missing on links made before this existed */
              item: z.number().int().min(0).max(149).optional(),
              sharedBy: z.number().int().min(1).max(200),
              count: z.number().int().min(1).max(100).optional(),
              parts: z.number().int().min(1).max(200).optional(),
              rest: z.number().int().min(1).max(100).optional(),
            }),
          )
          .max(300),
      }),
    )
    .min(1)
    .max(30),
  items: z
    .array(z.object({ name: z.string().max(120), quantity: z.number().positive().max(10000), lineTotal: money }))
    .max(150),
  charges: z.array(z.object({ label: z.string().max(80), amount: money })).max(30),
});

export type Snapshot = z.infer<typeof SnapshotSchema>;

/** A shared bill as the API returns it: the snapshot and who has paid. */
export type SharedBill = { snapshot: Snapshot; paid: string[] };

export const SLUG_RE = /^[A-Za-z0-9_-]{16,32}$/;

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

export function buildSnapshot(session: Session, split: SplitResult, transferInfo: string): Snapshot {
  const { bill } = session;
  const position = new Map(bill.items.map((i, at) => [i.id, at]));
  return {
    v: 1,
    merchant: bill.merchant ? clip(bill.merchant, 120) : null,
    currency: bill.currency,
    scannedAt: bill.scannedAt,
    total: billTotals(bill).payable,
    mode: session.mode,
    roundTo: split.roundTo,
    over: split.over,
    payerId: session.payerId,
    transferInfo: clip(transferInfo.trim(), 80),
    people: split.shares.map((s) => ({
      id: s.person.id,
      name: clip(s.person.name, 40) || "Teman",
      amount: s.amount,
      lines: s.lines.map((l) => ({
        name: clip(l.name || "Item", 120),
        item: position.get(l.itemId),
        sharedBy: l.sharedBy,
        ...(l.count ? { count: l.count } : {}),
        ...(l.parts ? { parts: l.parts } : {}),
        ...(l.rest ? { rest: l.rest } : {}),
      })),
    })),
    items: bill.items.map((i) => ({
      name: clip(i.name || "Item", 120),
      quantity: i.quantity > 0 ? i.quantity : 1,
      lineTotal: i.lineTotal,
    })),
    charges: bill.charges.map((c) => ({ label: clip(c.label || "Biaya", 80), amount: c.amount })),
  };
}
