import { describe, expect, it } from "vitest";
import { SAMPLE_BILL, SAMPLE_PEOPLE } from "../sample";
import { buildSnapshot, SLUG_RE, SnapshotSchema } from "../shared";
import { computeSplit } from "../split";
import type { Session } from "../session";
import { shareText } from "../share-text";

const session: Session = {
  id: "0b9c8d1e-2f3a-4b5c-8d7e-6f5a4b3c2d1e",
  bill: SAMPLE_BILL,
  people: SAMPLE_PEOPLE,
  mode: "items",
  assignments: { s1: ["raka", "dini"], s2: ["sasa"], s3: ["bima"], s4: ["raka", "dini", "sasa"], s5: ["bima"] },
  payerId: "raka",
  roundTo: 100,
};

describe("shared snapshot", () => {
  it("what the app builds passes the server's validation", () => {
    const split = computeSplit(session);
    const snap = buildSnapshot(session, split, "BCA 8830123456 a.n. Raka");
    expect(SnapshotSchema.safeParse(snap).success).toBe(true);
    expect(snap.people.reduce((a, p) => a + p.amount, 0)).toBe(split.collected);
  });
  it("long names and transfer details are clipped, not rejected", () => {
    const long = { ...session, people: SAMPLE_PEOPLE.map((p) => ({ ...p, name: p.name.repeat(20) })) };
    const snap = buildSnapshot(long, computeSplit(long), "x".repeat(300));
    expect(SnapshotSchema.safeParse(snap).success).toBe(true);
  });
  it("tells two items with the same name apart", () => {
    const bill = { ...SAMPLE_BILL, items: SAMPLE_BILL.items.map((i) => ({ ...i, name: "Es Teh" })) };
    const s = { ...session, bill };
    const snap = buildSnapshot(s, computeSplit(s), "");
    expect(SnapshotSchema.safeParse(snap).success).toBe(true);
    expect(snap.people.map((p) => p.lines.map((l) => l.item))).toEqual([[0, 3], [0, 3], [1, 3], [2, 4]]);
  });
  it("rejects unknown shapes", () => {
    expect(SnapshotSchema.safeParse({ v: 2 }).success).toBe(false);
  });
  it("the message ends with the link when there is one", () => {
    const split = computeSplit(session);
    const text = shareText({ bill: SAMPLE_BILL, split, payer: SAMPLE_PEOPLE[0], transferInfo: "", link: "https://x/b/abc" });
    expect(text.trim().endsWith("https://x/b/abc")).toBe(true);
  });
  it("slugs are 16 to 32 url-safe characters", () => {
    expect(SLUG_RE.test("rVRrJbapObcaXKupydVhIw")).toBe(true);
    expect(SLUG_RE.test("../../etc/passwd")).toBe(false);
    expect(SLUG_RE.test("short")).toBe(false);
  });
});
