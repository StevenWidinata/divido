import { billTotals, type Bill, type BillItem } from "./bill";
import { isWholeUnit, roundMoney } from "./receipt";
import type { Person } from "./people";

export type SplitMode = "equal" | "items";
export type RoundTo = 0 | 100 | 500 | 1000;

/** itemId -> ids of the people who shared it */
export type Assignments = Record<string, string[]>;

export type ShareLine = {
  itemId: string;
  name: string;
  /** how many people shared the item */
  sharedBy: number;
  /** this person's part of the item's printed price */
  portion: number;
};

export type Share = {
  person: Person;
  /** what they pay after rounding */
  amount: number;
  /** their exact part of the printed total, before rounding */
  exact: number;
  /** their part of the item prices, before tax, service and discounts */
  itemsSubtotal: number;
  lines: ShareLine[];
};

export type SplitResult = {
  mode: SplitMode;
  payable: number;
  shares: Share[];
  /** sum of amounts */
  collected: number;
  /** collected − payable, from rounding up */
  over: number;
  /** items nobody picked, split across everyone (per-item mode) */
  unassigned: BillItem[];
  roundTo: RoundTo;
};

export function computeSplit({
  bill,
  people,
  mode,
  assignments,
  roundTo,
}: {
  bill: Bill;
  people: Person[];
  mode: SplitMode;
  assignments: Assignments;
  roundTo: RoundTo;
}): SplitResult {
  const cur = bill.currency;
  const { payable, itemsSum } = billTotals(bill);
  const n = Math.max(1, people.length);
  const ids = new Set(people.map((p) => p.id));

  const lines = new Map<string, ShareLine[]>(people.map((p) => [p.id, []]));
  const itemsSubtotal = new Map<string, number>(people.map((p) => [p.id, 0]));
  const unassigned: BillItem[] = [];

  for (const item of bill.items) {
    let owners =
      mode === "equal" ? people.map((p) => p.id) : (assignments[item.id] ?? []).filter((id) => ids.has(id));
    if (owners.length === 0) {
      unassigned.push(item);
      owners = people.map((p) => p.id);
    }
    const portion = item.lineTotal / owners.length;
    for (const id of owners) {
      lines.get(id)?.push({ itemId: item.id, name: item.name, sharedBy: owners.length, portion });
      itemsSubtotal.set(id, (itemsSubtotal.get(id) ?? 0) + portion);
    }
  }

  // Tax, service, discounts, rounding and any misread difference are all inside
  // `payable`, so scaling each person's items by payable/itemsSum spreads them
  // in proportion to what each person ordered.
  const exact = people.map((p) =>
    mode === "equal" || itemsSum <= 0 ? payable / n : ((itemsSubtotal.get(p.id) ?? 0) * payable) / itemsSum,
  );

  const base = allocate(exact, payable, cur);
  const step = isWholeUnit(cur) && n > 1 ? roundTo : 0;
  const amounts = base.map((b) => (step > 0 ? Math.ceil(b / step) * step : b));
  const collected = roundMoney(amounts.reduce((a, b) => a + b, 0), cur);

  return {
    mode,
    payable,
    shares: people.map((person, i) => ({
      person,
      amount: amounts[i],
      exact: exact[i],
      itemsSubtotal: itemsSubtotal.get(person.id) ?? 0,
      lines: lines.get(person.id) ?? [],
    })),
    collected,
    over: roundMoney(collected - payable, cur),
    unassigned: mode === "items" ? unassigned : [],
    roundTo: step as RoundTo,
  };
}

/**
 * Turn exact shares into payable amounts (whole rupiah, or cents) that add up
 * to the total exactly, giving the leftover units to the largest remainders.
 */
export function allocate(exact: number[], total: number, currency: string): number[] {
  const unit = isWholeUnit(currency) ? 1 : 100;
  const scaled = exact.map((e) => e * unit);
  const target = Math.round(total * unit);
  const floors = scaled.map((s) => Math.floor(s + 1e-9));
  let left = target - floors.reduce((a, b) => a + b, 0);
  const order = scaled
    .map((s, i) => ({ i, frac: s - Math.floor(s + 1e-9) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  const result = [...floors];
  for (let k = 0; left > 0 && order.length > 0; k = (k + 1) % order.length, left--) {
    result[order[k].i] += 1;
  }
  for (let k = 0; left < 0 && order.length > 0; k = (k + 1) % order.length, left++) {
    result[order[order.length - 1 - k].i] -= 1;
  }
  return result.map((r) => r / unit);
}
