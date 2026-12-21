import { isWholeUnit } from "./receipt";

const cache = new Map<string, Intl.NumberFormat>();

function formatter(currency: string) {
  const key = currency.toUpperCase();
  let f = cache.get(key);
  if (!f) {
    const whole = isWholeUnit(key);
    try {
      f = new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: key,
        minimumFractionDigits: whole ? 0 : 2,
        maximumFractionDigits: whole ? 0 : 2,
      });
    } catch {
      f = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
    }
    cache.set(key, f);
  }
  return f;
}

/** Rp 25.000 (non-breaking space after the symbol, as id-ID writes it) */
export function money(value: number, currency = "IDR") {
  return formatter(currency).format(value);
}

/** 25.000, for receipt columns where the currency is already clear */
export function amount(value: number, currency = "IDR") {
  const whole = isWholeUnit(currency);
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(value);
}

/** Parse what someone typed: "25.000", "25000", "25,5" */
export function parseAmount(input: string, currency = "IDR"): number | null {
  const s = input.replace(/[^\d.,-]/g, "");
  if (!s) return null;
  let normalized: string;
  if (isWholeUnit(currency)) {
    // In rupiah both separators are thousands separators.
    normalized = s.replace(/[.,]/g, "");
  } else {
    const lastSep = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
    normalized =
      lastSep === -1
        ? s
        : s.slice(0, lastSep).replace(/[.,]/g, "") +
          "." +
          s.slice(lastSep + 1);
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}
