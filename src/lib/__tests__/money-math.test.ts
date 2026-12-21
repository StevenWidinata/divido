import { describe, expect, it } from "vitest";
import { checkReceipt, type Receipt } from "../receipt";
import { splitEqually } from "../split";
import { parseAmount, money } from "../money";
import { billFromReceipt, billTotals } from "../bill";
import { SAMPLE_BILL } from "../sample";

const base: Receipt = {
  is_receipt: true,
  merchant: "Test",
  currency: "IDR",
  items: [
    { name: "A", quantity: 2, unit_price: 32000, line_total: 64000 },
    { name: "B", quantity: 1, unit_price: 45000, line_total: 45000 },
  ],
  subtotal: 109000,
  charges: [
    { label: "Service", kind: "service", amount: 5450, rate_percent: 5 },
    { label: "PB1", kind: "tax", amount: 11445, rate_percent: 10 },
  ],
  discounts: [{ label: "Voucher", amount: 10000 }],
  rounding: 5,
  total: 115900,
  prices_include_tax: false,
  unreadable_notes: [],
};

describe("checkReceipt", () => {
  it("accepts a receipt that adds up", () => {
    const c = checkReceipt(base);
    expect(c.itemsSum).toBe(109000);
    expect(c.computedTotal).toBe(115900);
    expect(c.ok).toBe(true);
  });
  it("flags a misread digit", () => {
    const c = checkReceipt({ ...base, items: [{ ...base.items[0], line_total: 84000 }, base.items[1]] });
    expect(c.ok).toBe(false);
    expect(c.subtotalDiff).toBe(-20000);
    expect(c.totalDiff).toBe(-20000);
  });
  it("is fine without a printed subtotal or total", () => {
    expect(checkReceipt({ ...base, subtotal: null, total: null }).ok).toBe(true);
  });
});

describe("splitEqually", () => {
  it("splits evenly when it divides", () => {
    expect(splitEqually(120000, 4, "IDR")).toMatchObject({ share: 30000, over: 0 });
  });
  it("rounds rupiah shares up to Rp 100 and reports the excess", () => {
    const s = splitEqually(211300, 4, "IDR");
    expect(s.share).toBe(52900);
    expect(s.over).toBe(300);
    expect(s.share * 4).toBeGreaterThanOrEqual(211300);
  });
  it("never collects less than the bill", () => {
    for (let total = 1000; total < 500000; total += 7777) {
      for (let n = 1; n <= 12; n++) {
        const s = splitEqually(total, n, "IDR");
        expect(s.share * n).toBeGreaterThanOrEqual(total);
        expect(s.over).toBeLessThan(100 * n);
      }
    }
  });
  it("handles cents currencies", () => {
    const s = splitEqually(100, 3, "USD");
    expect(s.share).toBe(33.34);
    expect(s.over).toBe(0.02);
  });
});

describe("parseAmount", () => {
  it("reads rupiah however it is typed", () => {
    expect(parseAmount("25.000")).toBe(25000);
    expect(parseAmount("25,000")).toBe(25000);
    expect(parseAmount("Rp 1.250.000")).toBe(1250000);
    expect(parseAmount("")).toBeNull();
  });
  it("keeps decimals for other currencies", () => {
    expect(parseAmount("12,50", "EUR")).toBe(12.5);
    expect(parseAmount("1,234.56", "USD")).toBe(1234.56);
  });
  it("formats rupiah without decimals", () => {
    expect(money(25000).replace(/\s/g, " ")).toBe("Rp 25.000");
  });
});

describe("bill", () => {
  it("turns discounts negative and keeps the printed total payable", () => {
    const b = billFromReceipt(base);
    const t = billTotals(b);
    expect(b.charges.find((c) => c.kind === "discount")?.amount).toBe(-10000);
    expect(t.computed).toBe(115900);
    expect(t.payable).toBe(115900);
    expect(t.diff).toBe(0);
  });
  it("the sample receipt adds up", () => {
    expect(billTotals(SAMPLE_BILL)).toMatchObject({ computed: 211300, diff: 0 });
  });
});
