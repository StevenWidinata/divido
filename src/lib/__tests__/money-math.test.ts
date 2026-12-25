import { describe, expect, it } from "vitest";
import { checkReceipt, type Receipt } from "../receipt";
import { allocate, canServeAll, computeSplit, withPortions } from "../split";
import { shareText } from "../share-text";
import type { Bill } from "../bill";
import type { Person } from "../people";
import { parseAmount, money } from "../money";
import { billFromReceipt, billTotals } from "../bill";
import { SAMPLE_BILL, SAMPLE_SPLIT } from "../sample";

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

const bill = (items: number[], total: number): Bill => ({
  merchant: "T",
  currency: "IDR",
  items: items.map((v, i) => ({ id: `i${i}`, name: `Item ${i}`, quantity: 1, lineTotal: v })),
  charges: [{ id: "c", label: "Tax", kind: "tax", amount: total - items.reduce((a, b) => a + b, 0) }],
  printedTotal: total,
  pricesIncludeTax: false,
  notes: [],
  scannedAt: "2026-12-21T12:00:00Z",
});
const people = (n: number): Person[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));

describe("computeSplit, equal", () => {
  it("splits evenly when it divides", () => {
    const r = computeSplit({ bill: bill([100000], 120000), people: people(4), mode: "equal", assignments: {}, roundTo: 100 });
    expect(r.shares.map((s) => s.amount)).toEqual([30000, 30000, 30000, 30000]);
    expect(r.over).toBe(0);
  });
  it("rounds rupiah shares up to Rp 100 and reports the excess", () => {
    const r = computeSplit({ bill: bill([183000], 211300), people: people(4), mode: "equal", assignments: {}, roundTo: 100 });
    expect(r.shares.every((s) => s.amount === 52900)).toBe(true);
    expect(r.over).toBe(300);
  });
  it("without rounding, shares add up to the exact total", () => {
    const r = computeSplit({ bill: bill([183000], 211300), people: people(3), mode: "equal", assignments: {}, roundTo: 0 });
    expect(r.collected).toBe(211300);
    expect(r.over).toBe(0);
  });
  it("never collects less than the bill", () => {
    for (let total = 1000; total < 500000; total += 7777) {
      for (let n = 1; n <= 12; n++) {
        for (const roundTo of [0, 100, 500, 1000] as const) {
          const r = computeSplit({ bill: bill([total], total), people: people(n), mode: "equal", assignments: {}, roundTo });
          expect(r.collected).toBeGreaterThanOrEqual(total);
          expect(r.over).toBeLessThan(Math.max(1, roundTo) * n);
        }
      }
    }
  });
});

describe("computeSplit, per item", () => {
  const b = bill([60000, 30000, 10000], 115000); // 15% on top
  it("spreads tax in proportion to what each person ordered", () => {
    const r = computeSplit({
      bill: b,
      people: people(2),
      mode: "items",
      assignments: { i0: ["p0"], i1: ["p1"], i2: ["p0", "p1"] },
      roundTo: 0,
    });
    // p0: 60000 + 5000 = 65000 -> 74750; p1: 30000 + 5000 = 35000 -> 40250
    expect(r.shares.map((s) => s.amount)).toEqual([74750, 40250]);
    expect(r.collected).toBe(115000);
    expect(r.unassigned).toHaveLength(0);
  });
  it("splits items nobody picked across everyone", () => {
    const r = computeSplit({ bill: b, people: people(2), mode: "items", assignments: { i0: ["p0"] }, roundTo: 0 });
    expect(r.unassigned.map((i) => i.id)).toEqual(["i1", "i2"]);
    // p0: 60000 + 20000 = 80000 -> 92000; p1: 20000 -> 23000
    expect(r.shares.map((s) => s.amount)).toEqual([92000, 23000]);
  });
  it("ignores people who were removed", () => {
    const r = computeSplit({ bill: b, people: people(2), mode: "items", assignments: { i0: ["gone"] }, roundTo: 0 });
    expect(r.unassigned.map((i) => i.id)).toContain("i0");
    expect(r.collected).toBe(115000);
  });
  it("always adds up to the total when not rounding", () => {
    const awkward = bill([33333, 12345, 999], 54321);
    const r = computeSplit({
      bill: awkward,
      people: people(3),
      mode: "items",
      assignments: { i0: ["p0", "p1", "p2"], i1: ["p1"], i2: ["p2", "p0"] },
      roundTo: 0,
    });
    expect(r.collected).toBe(54321);
  });
});

describe("computeSplit, several servings on one line", () => {
  // 7 iced teas for 140.000
  const tea: Bill = { ...bill([140000], 140000), items: [{ id: "tea", name: "Es Teh", quantity: 7, lineTotal: 140000 }], charges: [] };
  const run = (owners: string[], n = 7, b = tea) =>
    computeSplit({ bill: b, people: people(n), mode: "items", assignments: { tea: owners }, roundTo: 0 });
  const amounts = (r: ReturnType<typeof run>) => r.shares.map((s) => s.amount);

  it("charges one glass each", () => {
    const r = run(people(7).map((p) => p.id));
    expect(amounts(r)).toEqual(Array(7).fill(20000));
    expect(r.unassigned).toHaveLength(0);
  });
  it("charges two glasses to whoever had two", () => {
    expect(amounts(run(["p0", "p0", "p1", "p2", "p3", "p4", "p5"]))).toEqual([40000, 20000, 20000, 20000, 20000, 20000, 0]);
  });
  it("splits only the glasses nobody took across everyone", () => {
    const r = run(["p0", "p0", "p0", "p1", "p1"], 2);
    expect(amounts(r)).toEqual([80000, 60000]);
    expect(r.unassigned.map((i) => i.id)).toEqual(["tea"]);
  });
  it("divides the line when more people join than there are glasses", () => {
    expect(amounts(run(people(8).map((p) => p.id), 8))).toEqual(Array(8).fill(17500));
  });
  it("always adds up to the total", () => {
    for (let q = 1; q <= 9; q++) {
      for (let taken = 0; taken <= q + 3; taken++) {
        const b = { ...tea, printedTotal: 154321, items: [{ ...tea.items[0], quantity: q, lineTotal: 133333 }] };
        const r = run(Array.from({ length: taken }, (_, i) => `p${(i * i) % 4}`), 4, b);
        expect(r.collected).toBe(154321);
        expect(r.shares.reduce((a, s) => a + s.itemsSubtotal, 0)).toBeCloseTo(133333, 4);
      }
    }
  });
  it("keeps the amounts of bills saved before servings existed", () => {
    for (let k = 1; k <= 7; k++) {
      const owners = people(k).map((p) => p.id);
      const s = withPortions({ bill: tea, assignments: { tea: owners } as Record<string, string[]>, portions: undefined as boolean | undefined });
      const r = run(s.assignments.tea);
      for (const [i, sh] of r.shares.entries()) expect(sh.exact).toBeCloseTo(i < k ? 140000 / k : 0, 4);
      expect(withPortions(s)).toBe(s);
    }
  });
  it("offers one each only when there is enough for everyone without one", () => {
    const ids = (n: number) => people(n).map((p) => p.id);
    const item = tea.items[0];
    expect(canServeAll(item, [], ids(7))).toEqual(ids(7));
    expect(canServeAll(item, [], ids(8))).toEqual([]);
    expect(canServeAll(item, ["p0", "p0"], ids(6))).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect(canServeAll(item, ["p0", "p0"], ids(7))).toEqual([]);
    expect(canServeAll({ quantity: 1 }, [], ids(1))).toEqual([]);
  });
  it("says how many each person had in the message", () => {
    const r = run(["p0", "p0", "p1"], 2);
    const t = shareText({ bill: tea, split: r, payer: null, transferInfo: "" });
    expect(t).toContain("- 2x Es Teh\n");
    expect(t).toContain("- Es Teh, sisa 4 (1/2)");
  });
});

describe("allocate", () => {
  it("gives leftover rupiah to the largest remainders", () => {
    expect(allocate([33.4, 33.3, 33.3], 100, "IDR")).toEqual([34, 33, 33]);
  });
  it("works in cents for other currencies", () => {
    expect(allocate([10 / 3, 10 / 3, 10 / 3], 10, "USD")).toEqual([3.34, 3.33, 3.33]);
  });
});

describe("shareText", () => {
  it("lists everyone, marks the payer and adds transfer details", () => {
    const b2 = bill([100000], 120000);
    const ps = people(3);
    const r = computeSplit({ bill: b2, people: ps, mode: "equal", assignments: {}, roundTo: 100 });
    const t = shareText({ bill: b2, split: r, payer: ps[0], transferInfo: "BCA 123" });
    expect(t).toContain("P0: *Rp 40.000* (sudah bayar ke kasir)");
    expect(t).toContain("P2: *Rp 40.000*");
    expect(t).toContain("Transfer ke P0: BCA 123");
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
  it("the sample per-item split adds up", () => {
    expect(SAMPLE_SPLIT.collected).toBeGreaterThanOrEqual(211300);
    expect(SAMPLE_SPLIT.unassigned).toHaveLength(0);
  });
});
