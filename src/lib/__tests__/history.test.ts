import { describe, expect, it } from "vitest";
import { SAMPLE_BILL, SAMPLE_PEOPLE } from "../sample";
import { SessionSchema, UNNAMED, owedByFriend, summarize, unpaid } from "../history";
import type { Session } from "../session";
import { computeSplit } from "../split";
import { uuid } from "../bill";

const session: Session = {
  id: "0b9c8d1e-2f3a-4b5c-8d7e-6f5a4b3c2d1e",
  bill: SAMPLE_BILL,
  people: SAMPLE_PEOPLE,
  mode: "items",
  assignments: { s1: ["raka", "dini"], s2: ["sasa"], s3: ["bima"], s4: ["raka", "dini", "sasa"], s5: ["bima"] },
  payerId: "raka",
  roundTo: 100,
  paid: ["dini", "nobody"],
};

describe("bill history", () => {
  it("a session the app builds passes the server's validation", () => {
    expect(SessionSchema.safeParse(session).success).toBe(true);
    expect(SessionSchema.safeParse({ ...session, share: { slug: "2MYSlbc910fk-Rcokk-1Qg", editToken: "a".repeat(43) } }).success).toBe(true);
  });

  it("refuses ids that aren't UUIDs and oversized data", () => {
    expect(SessionSchema.safeParse({ ...session, id: "../etc" }).success).toBe(false);
    expect(SessionSchema.safeParse({ ...session, people: [] }).success).toBe(false);
    const many = Array.from({ length: 31 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
    expect(SessionSchema.safeParse({ ...session, people: many }).success).toBe(false);
  });

  it("works out amounts on the server from the bill, not from the browser", () => {
    const s = summarize(session);
    const split = computeSplit(session);
    expect(s.people.map((p) => p.amount)).toEqual(split.shares.map((x) => x.amount));
    expect(s.total).toBe(split.payable);
    expect(s.paid).toEqual(["dini"]); // unknown ids dropped
  });

  it("unpaid leaves out the payer and anyone who transferred", () => {
    const e = {
      payerId: "a",
      paid: ["b"],
      people: [
        { id: "a", name: "Raka", amount: 100 },
        { id: "b", name: "Dini", amount: 100 },
        { id: "c", name: "Sasa", amount: 100 },
      ],
    };
    expect(unpaid(e).map((p) => p.id)).toEqual(["c"]);
  });

  it("adds up what each friend owes across bills, matching names loosely", () => {
    const owed = owedByFriend([
      {
        currency: "IDR",
        payerId: "a",
        paid: [],
        people: [
          { id: "a", name: "Raka", amount: 100000 },
          { id: "b", name: "Dini", amount: 87000 },
          { id: "c", name: "Orang 3", amount: 50000 },
          { id: "d", name: "Orang 4", amount: 40000 },
        ],
      },
      {
        currency: "IDR",
        payerId: "x",
        paid: ["z"],
        people: [
          { id: "x", name: "Raka", amount: 60000 },
          { id: "y", name: " dini ", amount: 13000 },
          { id: "z", name: "Bima", amount: 60000 },
        ],
      },
    ]);
    expect(owed).toEqual([
      { name: "Dini", amount: 100000, bills: 2, currency: "IDR" },
      { name: UNNAMED, amount: 90000, bills: 1, currency: "IDR" },
    ]);
  });

  it("makes v4 UUIDs the schema accepts", () => {
    const id = uuid();
    expect(SessionSchema.shape.id.safeParse(id).success).toBe(true);
    expect(id[14]).toBe("4");
  });
});
