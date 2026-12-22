import { roundMoney, sum, type Receipt } from "./receipt";

export type BillItem = {
  id: string;
  name: string;
  quantity: number;
  lineTotal: number;
};

export type BillCharge = {
  id: string;
  label: string;
  kind: "tax" | "service" | "other" | "discount" | "rounding";
  /** signed: discounts negative */
  amount: number;
};

/** The editable bill on screen, built from what the model read. */
export type Bill = {
  merchant: string | null;
  currency: string;
  items: BillItem[];
  charges: BillCharge[];
  /** the total printed on the receipt, what the table actually pays */
  printedTotal: number | null;
  pricesIncludeTax: boolean;
  notes: string[];
  scannedAt: string;
};

let counter = 0;
export function newId(prefix = "x") {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter}`;
}

/** A random v4 UUID. randomUUID needs HTTPS or localhost; a phone on the LAN may not have it. */
export function uuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function billFromReceipt(r: Receipt): Bill {
  const charges: BillCharge[] = [
    ...r.charges.map((c) => ({
      id: newId("c"),
      label: c.rate_percent != null && !c.label.includes("%")
        ? `${c.label} ${formatRate(c.rate_percent)}`
        : c.label,
      kind: c.kind,
      amount: c.amount,
    })),
    ...r.discounts.map((d) => ({
      id: newId("d"),
      label: d.label,
      kind: "discount" as const,
      amount: -Math.abs(d.amount),
    })),
  ];
  if (r.rounding !== 0) {
    charges.push({ id: newId("r"), label: "Pembulatan", kind: "rounding", amount: r.rounding });
  }
  return {
    merchant: r.merchant,
    currency: (r.currency || "IDR").toUpperCase(),
    items: r.items.map((i) => ({
      id: newId("i"),
      name: i.name,
      quantity: i.quantity,
      lineTotal: i.line_total,
    })),
    charges,
    printedTotal: r.total,
    pricesIncludeTax: r.prices_include_tax,
    notes: r.unreadable_notes,
    scannedAt: new Date().toISOString(),
  };
}

/** A bill typed in by hand: no photo, nothing printed to check against. */
export function emptyBill(): Bill {
  return {
    merchant: null,
    currency: "IDR",
    items: [],
    charges: [],
    printedTotal: null,
    pricesIncludeTax: false,
    notes: [],
    scannedAt: new Date().toISOString(),
  };
}

function formatRate(rate: number) {
  return `${Number.isInteger(rate) ? rate : rate.toFixed(1).replace(".", ",")}%`;
}

export type BillTotals = {
  itemsSum: number;
  computed: number;
  /** what gets split: the printed total when there is one */
  payable: number;
  /** printed − computed; non-zero means something was misread */
  diff: number;
};

export function billTotals(b: Bill): BillTotals {
  const c = b.currency;
  const itemsSum = roundMoney(sum(b.items.map((i) => i.lineTotal)), c);
  const computed = roundMoney(itemsSum + sum(b.charges.map((x) => x.amount)), c);
  const payable = b.printedTotal ?? computed;
  const diff = b.printedTotal == null ? 0 : roundMoney(b.printedTotal - computed, c);
  return { itemsSum, computed, payable, diff };
}
