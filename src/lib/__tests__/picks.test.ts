import { describe, expect, it } from "vitest";
import { SessionSchema } from "../history";
import { applyPicks, cleanPicks, fairPicks, mergePicks, openItems, pickableItems, withFriendPicks, type FriendPicks } from "../picks";
import { SAMPLE_BILL, SAMPLE_PEOPLE } from "../sample";
import type { Session } from "../session";
import { shareText } from "../share-text";
import { SnapshotSchema, buildSnapshot } from "../shared";
import { computeSplit } from "../split";

const base: Session = {
  id: "0b9c8d1e-2f3a-4b5c-8d7e-6f5a4b3c2d1e",
  bill: SAMPLE_BILL,
  people: SAMPLE_PEOPLE,
  mode: "items",
  portions: true,
  friendsPick: true,
  assignments: { s2: ["raka"] },
  payerId: "raka",
  roundTo: 100,
};
const snap = (s: Session) => buildSnapshot(s, computeSplit(s), "");
const at = (sec: number) => `2026-12-25T10:00:${String(sec).padStart(2, "0")}.12+00:00`;
const dini: FriendPicks = { personId: "dini", at: at(1), picks: { s1: 1, s4: 2 } };
const sasa: FriendPicks = { personId: "sasa", at: at(2), picks: { s4: 1, s3: 1 } };

describe("friends' picks", () => {
  it("keeps only items on the bill, capped at what the line has", () => {
    expect(cleanPicks(SAMPLE_BILL.items, { s1: 9, s2: 5, nope: 1, s3: 0 })).toEqual({ s1: 2, s2: 1 });
    expect(cleanPicks([{ id: "constructor", quantity: 1 }], {})).toEqual({});
  });

  it("replaces one person's items and leaves everyone else's", () => {
    const a = applyPicks({ s1: ["raka", "dini"], s2: ["dini"] }, SAMPLE_BILL.items, "dini", { s1: 1 });
    expect(a.s1).toEqual(["raka", "dini"]);
    expect(a.s2).toEqual([]);
  });

  it("friends and the creator see the same amounts, before and after the creator takes the picks in", () => {
    const overlaid = withFriendPicks(snap(base), [dini, sasa]);
    const merged = mergePicks(base, [dini, sasa]);
    const own = snap(merged);
    expect(overlaid.people).toEqual(own.people);
    expect(overlaid.over).toBe(own.over);
    expect(overlaid.items).toEqual(own.items);
    // once taken in, the server has nothing left to add
    expect(withFriendPicks(own, [dini, sasa])).toBe(own);
    expect(SnapshotSchema.safeParse(overlaid).success).toBe(true);
    expect(SnapshotSchema.safeParse(own).success).toBe(true);
    expect(SessionSchema.parse(merged).picksApplied).toEqual({ dini: at(1), sasa: at(2) });
  });

  it("a correction by the creator stays until that friend picks again", () => {
    const merged = mergePicks(base, [dini]);
    const corrected = { ...merged, assignments: { ...merged.assignments, s1: ["raka"] } };
    expect(mergePicks(corrected, [dini])).toBe(corrected);
    expect(mergePicks(corrected, [{ ...dini, at: at(9) }]).assignments.s1).toEqual(["raka", "dini"]);
  });

  it("ignores strangers, and everything while picking is off", () => {
    expect(mergePicks(base, [{ ...dini, personId: "x" }])).toBe(base);
    const off = { ...base, friendsPick: false };
    expect(mergePicks(off, [dini])).toBe(off);
    const s = snap(off);
    expect(withFriendPicks(s, [dini])).toBe(s);
    expect(pickableItems(s)).toBeNull();
    expect(s.items[0]).not.toHaveProperty("owners");
    expect(pickableItems(snap({ ...base, mode: "equal" }))).toBeNull();
  });

  it("never hands out more servings than there are, unless someone asks to share", () => {
    const tea = [{ id: "t", name: "Es Teh", quantity: 3 }];
    const fair = (owners: string[], n: number, join: string[] = []) => fairPicks(tea, { t: owners }, "me", { t: n }, join);
    expect(fair(["a", "b"], 1)).toEqual({ picks: { t: 1 }, short: [] });
    expect(fair(["a", "b"], 2)).toEqual({ picks: { t: 1 }, short: ["t"] });
    expect(fair(["a", "b", "c"], 1)).toEqual({ picks: {}, short: ["t"] });
    expect(fair(["a", "b", "c"], 1, ["t"])).toEqual({ picks: { t: 1 }, short: [] });
    // already sharing: saving again, or something else, keeps it
    expect(fair(["a", "b", "c", "me"], 1)).toEqual({ picks: { t: 1 }, short: [] });
    expect(fair(["a", "b", "c", "me"], 2, ["t"])).toEqual({ picks: { t: 1 }, short: ["t"] });
    expect(fair(["a", "me", "me"], 1)).toEqual({ picks: { t: 1 }, short: [] });
    // a pizza is always shareable
    expect(fairPicks([{ id: "p", name: "Pizza", quantity: 1 }], { p: ["a"] }, "me", { p: 1 }, [])).toEqual({ picks: { p: 1 }, short: [] });
  });

  it("a locked bill takes no more picks, except the last ones it missed", () => {
    const locked = { ...base, locked: true };
    expect(mergePicks(locked, [dini])).toBe(locked);
    expect(mergePicks(locked, [dini], true).assignments.s4).toEqual(["dini", "dini"]);
    const s = snap(locked);
    expect(pickableItems(s)).toBeNull();
    expect(withFriendPicks(s, [dini])).toBe(s);
    expect(SnapshotSchema.parse(s)).toMatchObject({ locked: true, picksApplied: {} });
    expect(SessionSchema.parse(locked).locked).toBe(true);
  });

  it("knows what is still open", () => {
    const merged = mergePicks(base, [dini, sasa]);
    expect(openItems(SAMPLE_BILL.items, merged.assignments).map((i) => i.id)).toEqual(["s1", "s5"]);
  });

  it("the message asks people to pick until everything is taken, then lists amounts", () => {
    const link = "https://x/b/abc";
    const text = (s: Session) =>
      shareText({ bill: s.bill, split: computeSplit(s), payer: SAMPLE_PEOPLE[0], transferInfo: "BCA 1", link, friendsPick: true });
    expect(text(base)).toContain("ketuk yang kamu makan");
    expect(text(base)).not.toContain("Dini:");
    const full = { ...base, assignments: { s1: ["raka", "dini"], s2: ["sasa"], s3: ["bima"], s4: ["raka", "dini", "sasa"], s5: ["bima"] } };
    expect(text(full)).toContain("Dini: *");
  });
});
