import { billTotals, type Bill, type BillItem } from "./bill";
import { isWholeUnit, roundMoney } from "./receipt";
import type { Person } from "./people";

export type SplitMode = "equal" | "items";
export type RoundTo = 0 | 100 | 500 | 1000;

/**
 * itemId -> who had it. On a line with several servings ("7x Es Teh") an id
 * appears once per serving that person took; elsewhere, once per person.
 */
export type Assignments = Record<string, string[]>;

/** Above this a quantity is more likely a weight (250 gram) than servings to hand out. */
const MAX_SERVINGS = 100;

/** How many servings a line can be handed out in, or 1 when it is a single thing. */
export function servings(item: Pick<BillItem, "quantity">): number {
  const q = item.quantity;
  return Number.isInteger(q) && q > 1 && q <= MAX_SERVINGS ? q : 1;
}

/** id -> servings taken, in the order people were added. */
export function countOwners(item: Pick<BillItem, "quantity">, owners: string[]): Map<string, number> {
  const single = servings(item) === 1;
  const counts = new Map<string, number>();
  for (const id of owners) counts.set(id, single ? 1 : (counts.get(id) ?? 0) + 1);
  return counts;
}

/**
 * Everyone who has none of a line yet, when there is a serving left for each of
 * them; empty when they can't all get one.
 */
export function canServeAll(item: Pick<BillItem, "quantity">, owners: string[], people: string[]): string[] {
  const total = servings(item);
  const without = people.filter((id) => !owners.includes(id));
  return total > 1 && owners.length + without.length <= total ? without : [];
}

/**
 * Bills saved before servings existed list each person once, sharing the whole
 * line. Give each of them enough servings to cover it, so nobody's amount changes.
 */
export function withPortions<T extends { bill: Pick<Bill, "items">; assignments: Assignments; portions?: boolean }>(s: T): T {
  if (s.portions) return s;
  const assignments = { ...s.assignments };
  for (const item of s.bill.items) {
    const owners = [...new Set(assignments[item.id] ?? [])];
    const q = servings(item);
    if (q === 1 || owners.length === 0) continue;
    const each = Math.ceil(q / owners.length);
    assignments[item.id] = owners.flatMap((id) => Array<string>(each).fill(id));
  }
  return { ...s, assignments, portions: true };
}

export type ShareLine = {
  itemId: string;
  name: string;
  /** how many ways it was shared; 1 when this person had it to themselves */
  sharedBy: number;
  /** whole servings this person took from a line with several */
  count?: number;
  /** their parts out of `sharedBy`, when more than one */
  parts?: number;
  /** set when this is their part of the servings nobody took: how many there were */
  rest?: number;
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
  /** items nobody picked, or with servings left over; what is left is split across everyone (per-item mode) */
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
    const add = (id: string, line: Omit<ShareLine, "itemId" | "name">) => {
      lines.get(id)?.push({ itemId: item.id, name: item.name, ...line });
      itemsSubtotal.set(id, (itemsSubtotal.get(id) ?? 0) + line.portion);
    };
    const owners = mode === "equal" ? [] : (assignments[item.id] ?? []).filter((id) => ids.has(id));
    const counts = countOwners(item, owners);
    const taken = [...counts.values()].reduce((a, b) => a + b, 0);
    if (taken === 0) {
      if (mode === "items") unassigned.push(item);
      for (const p of people) add(p.id, { sharedBy: n, portion: item.lineTotal / n });
      continue;
    }

    const total = servings(item);
    if (total > 1 && taken <= total) {
      const each = item.lineTotal / total;
      for (const [id, count] of counts) add(id, { sharedBy: 1, count, portion: each * count });
      const rest = total - taken;
      if (rest > 0) {
        unassigned.push(item);
        for (const p of people) add(p.id, { sharedBy: n, rest, portion: (each * rest) / n });
      }
      continue;
    }

    // One thing shared, or more takers than servings: divide the line by parts.
    const even = new Set(counts.values()).size === 1;
    for (const [id, count] of counts) {
      add(id, {
        sharedBy: even ? counts.size : taken,
        ...(!even && count > 1 ? { parts: count } : {}),
        portion: (item.lineTotal * count) / taken,
      });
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
