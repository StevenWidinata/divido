import { z } from "zod/v4";

/**
 * What the model returns when it reads a receipt photo. Amounts are in the
 * receipt's currency in its normal unit (rupiah, not cents).
 */
export const ReceiptItemSchema = z.object({
  name: z.string(),
  quantity: z.number(),
  unit_price: z.number().nullable(),
  line_total: z.number(),
});

export const ReceiptChargeSchema = z.object({
  label: z.string(),
  kind: z.enum(["tax", "service", "other"]),
  amount: z.number(),
  rate_percent: z.number().nullable(),
});

export const ReceiptDiscountSchema = z.object({
  label: z.string(),
  amount: z.number(),
});

export const ReceiptSchema = z.object({
  is_receipt: z.boolean(),
  merchant: z.string().nullable(),
  currency: z.string(),
  items: z.array(ReceiptItemSchema),
  subtotal: z.number().nullable(),
  charges: z.array(ReceiptChargeSchema),
  discounts: z.array(ReceiptDiscountSchema),
  rounding: z.number(),
  total: z.number().nullable(),
  prices_include_tax: z.boolean(),
  unreadable_notes: z.array(z.string()),
});

export type Receipt = z.infer<typeof ReceiptSchema>;
export type ReceiptItem = z.infer<typeof ReceiptItemSchema>;
export type ReceiptCharge = z.infer<typeof ReceiptChargeSchema>;

/** Currencies that are never written with decimals on a receipt. */
const WHOLE_UNIT = new Set(["IDR", "JPY", "KRW", "VND"]);

export function isWholeUnit(currency: string) {
  return WHOLE_UNIT.has(currency.toUpperCase());
}

export function roundMoney(value: number, currency: string) {
  return isWholeUnit(currency)
    ? Math.round(value)
    : Math.round(value * 100) / 100;
}

export function sum(values: number[]) {
  return values.reduce((a, b) => a + b, 0);
}

export type ReceiptCheck = {
  itemsSum: number;
  /** items + charges − discounts + rounding */
  computedTotal: number;
  printedSubtotal: number | null;
  printedTotal: number | null;
  /** printedTotal − computedTotal, 0 when no total was printed */
  totalDiff: number;
  /** printedSubtotal − itemsSum, 0 when no subtotal was printed */
  subtotalDiff: number;
  ok: boolean;
};

/** Does the receipt add up the way it was printed? */
export function checkReceipt(r: Receipt): ReceiptCheck {
  const c = r.currency;
  const itemsSum = roundMoney(sum(r.items.map((i) => i.line_total)), c);
  const computedTotal = roundMoney(
    itemsSum +
      sum(r.charges.map((x) => x.amount)) -
      sum(r.discounts.map((x) => x.amount)) +
      r.rounding,
    c,
  );
  const tolerance = isWholeUnit(c) ? 1 : 0.01;
  const totalDiff =
    r.total == null ? 0 : roundMoney(r.total - computedTotal, c);
  const subtotalDiff =
    r.subtotal == null ? 0 : roundMoney(r.subtotal - itemsSum, c);
  return {
    itemsSum,
    computedTotal,
    printedSubtotal: r.subtotal,
    printedTotal: r.total,
    totalDiff,
    subtotalDiff,
    ok: Math.abs(totalDiff) <= tolerance && Math.abs(subtotalDiff) <= tolerance,
  };
}

/** Smaller is better: how far a reading is from adding up. */
export function checkDistance(check: ReceiptCheck) {
  return Math.abs(check.totalDiff) + Math.abs(check.subtotalDiff);
}
