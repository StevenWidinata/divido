import { isWholeUnit, roundMoney } from "./receipt";

export type EqualSplit = {
  people: number;
  total: number;
  /** what each person pays, same value for everyone */
  share: number;
  /** share × people − total: what is collected beyond the bill after rounding up */
  over: number;
  /** the step shares were rounded up to, 0 when the bill divides evenly */
  roundedTo: number;
};

/**
 * Split a bill evenly. Rupiah shares that aren't a round Rp 100 are rounded up,
 * so nobody has to hand over Rp 52.825; the small excess is
 * reported rather than hidden.
 */
export function splitEqually(
  total: number,
  people: number,
  currency: string,
): EqualSplit {
  const n = Math.max(1, Math.floor(people));
  const exact = total / n;
  if (isWholeUnit(currency)) {
    const step = 100;
    // One person pays the bill as printed; a group pays round amounts.
    if (n === 1 || exact % step === 0) {
      return { people: n, total, share: exact, over: 0, roundedTo: 0 };
    }
    const share = Math.ceil(exact / step) * step;
    return { people: n, total, share, over: share * n - total, roundedTo: step };
  }
  const share = Math.ceil(exact * 100) / 100;
  return {
    people: n,
    total,
    share,
    over: roundMoney(share * n - total, currency),
    roundedTo: share === exact ? 0 : 0.01,
  };
}
