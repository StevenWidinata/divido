import type { Bill, BillItem } from "./bill";
import type { Session } from "./session";
import { snapshotPeople, type Snapshot } from "./shared";
import { computeSplit, countOwners, servings, type Assignments } from "./split";

/**
 * Friends picking their own food from the shared link. Each person's picks are
 * saved whole, with a time. The creator's browser takes in the ones it hasn't
 * seen; until then the server lays them over the snapshot, so every friend sees
 * amounts that are up to date even when the creator's phone is off.
 */

/** item id -> servings; items left out were not picked */
export type Picks = Record<string, number>;

export type FriendPicks = { personId: string; at: string; picks: Picks };

type Item = Pick<BillItem, "id" | "quantity">;

const countOf = (picks: Picks, id: string) => (Object.hasOwn(picks, id) ? picks[id] : 0);

/** Only items on this bill, and never more servings than the line has. */
export function cleanPicks(items: Item[], picks: Picks): Picks {
  return Object.fromEntries(
    items.map((i) => [i.id, Math.min(countOf(picks, i.id), servings(i))] as const).filter(([, n]) => n > 0),
  );
}

/** Replace everything one person had with their own picks. */
export function applyPicks(assignments: Assignments, items: Item[], personId: string, picks: Picks): Assignments {
  const next = { ...assignments };
  for (const item of items) {
    const others = (assignments[item.id] ?? []).filter((id) => id !== personId);
    const n = Math.min(countOf(picks, item.id), servings(item));
    next[item.id] = [...others, ...Array<string>(n).fill(personId)];
  }
  return next;
}

/** Picks saved after the ones already taken in. Times all come from the same database column. */
export function unseen(list: FriendPicks[], people: { id: string }[], applied: Record<string, string> | undefined) {
  const ids = new Set(people.map((p) => p.id));
  return list.filter((p) => ids.has(p.personId) && Date.parse(p.at) > Date.parse(applied?.[p.personId] ?? "1970-01-01"));
}

/**
 * Keep one person from taking servings someone else already has. Going up is
 * limited to what is left; sharing a line that is all taken has to be asked for
 * (`join`). A line that is a single thing can always be shared.
 */
export function fairPicks(
  items: (Item & { name: string })[],
  assignments: Assignments,
  personId: string,
  picks: Picks,
  join: string[],
): { picks: Picks; short: string[] } {
  const fair = cleanPicks(items, picks);
  const short: string[] = [];
  for (const item of items) {
    const wanted = countOf(fair, item.id);
    const total = servings(item);
    if (total === 1 || wanted === 0) continue;
    const owners = assignments[item.id] ?? [];
    const mine = owners.filter((id) => id === personId).length;
    const left = Math.max(0, total - (owners.length - mine));
    if (wanted <= Math.max(mine, left)) continue;
    const allowed = mine === 0 && left === 0 && join.includes(item.id) ? 1 : Math.max(mine, left);
    if (allowed > 0) fair[item.id] = allowed;
    else delete fair[item.id];
    if (allowed < wanted) short.push(item.id);
  }
  return { picks: fair, short };
}

/**
 * Take new picks into the creator's bill. Returns the same session when there
 * are none. A locked bill takes none, except the last ones saved before the
 * lock reached the server (`lastCall`).
 */
export function mergePicks(session: Session, list: FriendPicks[], lastCall = false): Session {
  if (!session.friendsPick || (session.locked && !lastCall)) return session;
  const fresh = unseen(list, session.people, session.picksApplied);
  if (fresh.length === 0) return session;
  let assignments = session.assignments;
  for (const p of fresh) assignments = applyPicks(assignments, session.bill.items, p.personId, p.picks);
  const times = { ...session.picksApplied, ...Object.fromEntries(fresh.map((p) => [p.personId, p.at])) };
  const picksApplied = Object.fromEntries(Object.entries(times).filter(([id]) => session.people.some((p) => p.id === id)));
  return { ...session, assignments, picksApplied };
}

type PickableItem = Snapshot["items"][number] & { id: string };

/** The snapshot's items, when friends may pick from them. */
export function pickableItems(s: Snapshot): PickableItem[] | null {
  if (!s.friendsPick || s.locked || s.mode !== "items") return null;
  const items = s.items.filter((i): i is PickableItem => i.id !== undefined);
  return items.length > 0 && items.length === s.items.length ? items : null;
}

export const snapshotAssignments = (items: PickableItem[]): Assignments =>
  Object.fromEntries(items.map((i) => [i.id, i.owners ?? []]));

/** Items that still have something nobody took. */
export function openItems(items: Item[], assignments: Assignments) {
  return items.filter((i) => {
    const taken = [...countOwners(i, assignments[i.id] ?? []).values()].reduce((a, b) => a + b, 0);
    return taken === 0 || taken < servings(i);
  });
}

/** Lay picks the creator hasn't taken in yet over the snapshot, and work out the amounts again. */
export function withFriendPicks(s: Snapshot, list: FriendPicks[]): Snapshot {
  const items = pickableItems(s);
  if (!items) return s;
  const fresh = unseen(list, s.people, s.picksApplied);
  if (fresh.length === 0) return s;
  let assignments = snapshotAssignments(items);
  for (const p of fresh) assignments = applyPicks(assignments, items, p.personId, p.picks);
  const bill: Bill = {
    merchant: s.merchant,
    currency: s.currency,
    items,
    charges: s.charges.map((c, i) => ({ id: `c${i}`, label: c.label, kind: "other", amount: c.amount })),
    printedTotal: s.total,
    pricesIncludeTax: false,
    notes: [],
    scannedAt: s.scannedAt,
  };
  const split = computeSplit({
    bill,
    people: s.people.map(({ id, name }) => ({ id, name })),
    mode: "items",
    assignments,
    roundTo: s.roundTo === 100 || s.roundTo === 500 || s.roundTo === 1000 ? s.roundTo : 0,
  });
  return {
    ...s,
    over: split.over,
    people: snapshotPeople(split, items),
    items: items.map((i) => ({ ...i, owners: assignments[i.id] })),
  };
}
