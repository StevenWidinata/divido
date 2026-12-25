import { uuid, type Bill } from "./bill";
import { makePeople, resizePeople, type Person } from "./people";
import { withPortions, type Assignments, type RoundTo, type SplitMode } from "./split";

/** Everything about one bill being split, kept between visits. */
export type Session = {
  /** stable id for this bill, also its key in the saved history */
  id: string;
  bill: Bill;
  people: Person[];
  mode: SplitMode;
  assignments: Assignments;
  /** assignments count servings; missing on bills saved before that existed */
  portions?: boolean;
  payerId: string | null;
  roundTo: RoundTo;
  /** set once the bill has been shared by link; the token lets this browser update it */
  share?: { slug: string; editToken: string } | null;
  /** friends may pick their own food from the shared link */
  friendsPick?: boolean;
  /** the amounts are final: nothing that changes them can be edited until it is opened again */
  locked?: boolean;
  /** person id -> time of their latest picks already taken into `assignments` */
  picksApplied?: Record<string, string>;
  /** who has transferred, as ticked on this device; a shared link keeps its own list */
  paid?: string[];
};

const SESSION_KEY = "divido:session:v2";
const OLD_KEY = "divido:bill:v1";
const TRANSFER_KEY = "divido:transfer";
const NAMES_KEY = "divido:names";

export function newSession(bill: Bill, count: number, previous: Person[] | null): Session {
  const people = previous && previous.length ? resizePeople(previous, count) : makePeople(count);
  return {
    id: uuid(),
    bill,
    people,
    mode: "equal",
    assignments: {},
    portions: true,
    payerId: people[0]?.id ?? null,
    roundTo: 100,
  };
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Session;
      if (s?.bill && Array.isArray(s.bill.items) && Array.isArray(s.people) && s.people.length) {
        // Bills saved before history existed get their id now.
        return withPortions(typeof s.id === "string" && s.id ? s : { ...s, id: uuid() });
      }
    }
    // Bills saved before names and per-item splitting existed.
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const o = JSON.parse(old) as { bill: Bill; people: number };
      localStorage.removeItem(OLD_KEY);
      if (o?.bill && Array.isArray(o.bill.items)) return newSession(o.bill, o.people || 2, null);
    }
  } catch {
    // unreadable storage: start fresh
  }
  return null;
}

export function saveSession(s: Session | null) {
  try {
    if (s) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      localStorage.setItem(NAMES_KEY, JSON.stringify(s.people));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // private mode or storage full: the split still works for this visit
  }
}

/** The friends from the last bill, so their names come back on the next one. */
export function loadLastPeople(): Person[] | null {
  try {
    const raw = localStorage.getItem(NAMES_KEY);
    const p = raw ? (JSON.parse(raw) as Person[]) : null;
    return Array.isArray(p) && p.length ? p : null;
  } catch {
    return null;
  }
}

export function loadTransferInfo() {
  try {
    return localStorage.getItem(TRANSFER_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveTransferInfo(v: string) {
  try {
    localStorage.setItem(TRANSFER_KEY, v);
  } catch {
    // ignore
  }
}
