import type { Receipt, ReceiptCharge, ReceiptItem } from "./receipt";

/**
 * Turns the plain text of an Indonesian receipt into the same shape the AI
 * returns. Used when a receipt is read on the phone itself. It only reports
 * what it finds: the app then checks that the lines add up to the total.
 */

// 25.000 | 25,000 | 25.000,00 | 25000 | 25k, with digits OCR often mistakes for letters.
const D = "[\\dOoIl]";
const AMOUNT = `(?:rp\\.?\\s*)?[-(]?\\s*(?:rp\\.?\\s*)?(?:${D}{1,3}(?:[.,]\\s?${D}{3})+(?:[.,]\\d{2})?|\\d{3,8}(?:[.,]00)?|\\d{1,4}\\s?k|0)\\)?-?`;
const TRAILING = new RegExp(`(?:^|[\\s:=@x×])(${AMOUNT})[\\s.,|:;'"_]*$`, "i");

const SUBTOTAL = /\bsub\s*[-.]?\s*tota[l1i]\b/i;
const TOTAL = /\b(?:grand\s*)?tota[l1i]\b|\bjumlah\s+(?:tagihan|bayar)\b|\btagihan\b/i;
const GRAND = /\bgrand\b|\btota[l1i]\s+(?:bayar|tagihan|pembayaran|akhir)\b|\bjumlah\s+(?:tagihan|bayar)\b/i;
const NOT_A_TOTAL = /\btota[l1i]\s+(?:item|qty|quantity|pcs|produk|menu|disc|disk|hemat|pajak|tax)/i;
const TAX = /\bp[bp][1il]{1,2}\b|\bpbjt\b|\bppn\b|\bpajak\b|\btax\b|\bvat\b/i;
const SERVICE = /\bserv(?:ice|is)?\b|\bsvc\b|\bs\.?c\.?(?=\s|$|\()|\bpelayanan\b/i;
const ROUNDING = /\bpembulatan\b|\brounding\b/i;
const DISCOUNT = /\bdis[ck](?:ount|on)?\b|\bpotongan\b/i;
const PROMO = /\bpromo\b|\bvoucher\b|\bhemat\b/i;
const OTHER = /^(?:biaya|ongkir|ongkos|kemasan|packaging|delivery|platform)\b|\b(?:delivery|platform|packaging|admin)\s+fee\b/i;
const PAYMENT =
  /^(?:tunai|cash|bayar|dibayar|pembayaran|payment|paid|kembali(?:an)?|change|debit|kredit|credit|kartu|card|qris|gopay|go-pay|ovo|dana|shopee\s?pay|linkaja|edc|visa|master\s?card|bca|mandiri|bni|bri|transfer|saldo)\b/i;
const HEADER =
  /^(?:jl\b|jln\b|jalan\b|ruko\b|telp|tel\b|phone|hp\b|wa\b|npwp|no\b|nomor|nota\b|struk\b|bill\b|order\b|invoice|inv\b|trx|kasir|cashier|server\b|waiter|pelayan\b|meja|table\b|tanggal|tgl|date|jam\b|time\b|pax\b|guest|cust|pelanggan|nama\b|antrian|queue|dine|take\s?away|qty\b|item\b|pos\b|check\b|closed|opened)/i;
const DATE_OR_TIME = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b/;
const INCLUSIVE = /(?:termasuk|sudah|incl(?:ude[sd]?|usive|\.)?)\s*(?:pajak|ppn|pb1|tax)|\b(?:tax|pajak|ppn|pb1)\s+incl/i;

const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;

/** "Rp 25.000,00" -> 25000. Null when it can't be a rupiah price. */
function rupiah(token: string, anyNumber: boolean): number | null {
  const negative = /^\s*(?:rp\.?\s*)?[-(]/i.test(token) || /-\s*$/.test(token);
  let t = token.replace(/rp\.?/gi, "").replace(/[\s()-]/g, "");
  const thousands = /k$/i.test(t);
  t = t.replace(/k$/i, "").replace(/[Oo]/g, "0").replace(/[Il]/g, "1");
  const grouped = /[.,]\d{3}/.test(t);
  t = t.replace(/[.,]\d{2}$/, "").replace(/[.,]/g, "");
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t) * (thousands ? 1000 : 1);
  // A bare number that isn't a round price is a phone, table or order number,
  // except next to a word like "Service", where Rp 375 is quite normal.
  if (!anyNumber && !grouped && !thousands && n % 50 !== 0) return null;
  return negative ? -n : n;
}

/** Splits the prices off the right-hand end of a line. */
function takeAmounts(line: string): { label: string; amounts: number[] } {
  const amounts: number[] = [];
  const isCharge = [TAX, SERVICE, ROUNDING, DISCOUNT].some((k) => k.test(line));
  let label = line;
  while (amounts.length < 3) {
    const m = TRAILING.exec(label);
    if (!m) break;
    const n = rupiah(m[1], isCharge);
    if (n === null) break;
    amounts.unshift(n);
    label = label.slice(0, m.index + m[0].indexOf(m[1])).trimEnd();
  }
  return { label: label.replace(/[\s:=.|_-]+$/, "").trim(), amounts };
}

const cleanName = (s: string) =>
  s
    .replace(/^[^\p{L}\d]+|[^\p{L}\d)%]+$/gu, "")
    .replace(/\s+/g, " ")
    .slice(0, 80);

/** WARUNG BU SRI -> Warung Bu Sri; mixed case is left as printed. */
const readable = (s: string) =>
  s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(/.-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : s;

function rate(label: string): number | null {
  const m = /(\d{1,2}(?:[.,]\d{1,2})?)\s*%/.exec(label);
  return m ? Number(m[1].replace(",", ".")) : null;
}

/** "2 x", "2x", "x2" or a plain number in front of the name. */
const LEADING_QTY = /^(?:(\d{1,3})\s*[x×]\s*|[x×]\s*(\d{1,3})\s+|(\d{1,2})\s+)(?=\p{L})/iu;
const TRAILING_QTY = /\s(?:[x×]\s*(\d{1,3})|(\d{1,3})\s*(?:[x×@]|pcs|porsi))\s*@?$/i;
/** A line that only says how many and for how much: "2 x 25.000", "2 @", "2 pcs x". */
const ONLY_QTY = /^(?:[x×]\s*)?(\d{1,3})\s*(?:pcs|porsi)?\s*[x×@]*\s*$/i;

function toItem(rawName: string, amounts: number[]): ReceiptItem | null {
  let name = rawName;
  let quantity: number | null = null;
  const lead = LEADING_QTY.exec(name);
  if (lead) {
    quantity = Number(lead[1] ?? lead[2] ?? lead[3]);
    name = name.slice(lead[0].length);
  } else {
    const trail = TRAILING_QTY.exec(name);
    if (trail) {
      quantity = Number(trail[1] ?? trail[2]);
      name = name.slice(0, trail.index);
    }
  }
  const total = amounts[amounts.length - 1];
  const unit = amounts.length > 1 ? amounts[amounts.length - 2] : null;
  if (unit && quantity === null) {
    // "Es Teh 2 8.000 16.000": the bare 2 is a quantity only if the sum agrees.
    const bare = /\s(\d{1,3})$/.exec(name);
    if (bare && Number(bare[1]) * unit === total) {
      quantity = Number(bare[1]);
      name = name.slice(0, bare.index);
    } else if (total % unit === 0 && total / unit <= 99) {
      quantity = total / unit;
    }
  }
  name = cleanName(name);
  if (letters(name) < 2 || total <= 0) return null;
  const q = quantity || 1;
  return { name: readable(name), quantity: q, unit_price: total / q, line_total: total };
}

export function receiptFromText(text: string): Receipt {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[|~_*]+/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const hasSubtotal = lines.some((l) => SUBTOTAL.test(l));

  const items: ReceiptItem[] = [];
  const charges: ReceiptCharge[] = [];
  const discounts: Receipt["discounts"] = [];
  const totals: { value: number; grand: boolean; chargesBefore: number }[] = [];
  let subtotal: number | null = null;
  let rounding = 0;
  let inclusive = false;
  let inSummary = false;
  let merchant: string | null = null;
  /** a name or label whose price is on the next line */
  let pending: string | null = null;

  for (const line of lines) {
    if (INCLUSIVE.test(line)) {
      inclusive = true;
      pending = null;
      continue;
    }
    const taken = takeAmounts(line);
    const { amounts } = taken;
    let { label } = taken;
    const isPayment = PAYMENT.test(label);
    const isHeader = HEADER.test(label) || DATE_OR_TIME.test(line);

    if (amounts.length === 0) {
      // Roundings are the one amount small enough to look like any other number: "Pembulatan -15".
      const small = ROUNDING.test(line) ? /(-?)\s*(\d{1,2})$/.exec(line) : null;
      if (small) {
        rounding = Number(small[2]) * (small[1] ? -1 : 1);
        inSummary = true;
        pending = null;
        continue;
      }
      if (!merchant && items.length === 0 && !isHeader && letters(line) >= 3 && letters(line) / line.length > 0.55) {
        merchant = readable(cleanName(line));
      }
      const keep = !isPayment && !isHeader && letters(label) >= 2;
      if (keep) pending = label;
      else if (!ONLY_QTY.test(line)) pending = null;
      continue;
    }

    const amount = amounts[amounts.length - 1];
    const onlyQty = ONLY_QTY.exec(label);

    // "Nasi Goreng" / "2 x 25.000  50.000", or the quantity printed under a finished line.
    if (!inSummary && onlyQty) {
      const quantity = Number(onlyQty[1]) || 1;
      const total = amounts.length > 1 ? amount : amount * quantity;
      const last = items[items.length - 1];
      if (pending) {
        const item = toItem(pending, [total]);
        if (item) items.push({ ...item, quantity, unit_price: total / quantity });
      } else if (last && (last.line_total === total || last.line_total === amount)) {
        last.quantity = quantity;
        last.line_total = total;
        last.unit_price = total / quantity;
      }
      pending = null;
      continue;
    }
    if (letters(label) < 2 && pending) label = pending;
    pending = null;

    if (PAYMENT.test(label)) {
      if (items.length > 0) inSummary = true;
      continue;
    }
    if (SUBTOTAL.test(label)) {
      subtotal = amount;
      inSummary = true;
    } else if (ROUNDING.test(label)) {
      rounding = amount;
      inSummary = true;
    } else if (DISCOUNT.test(label) || (PROMO.test(label) && (inSummary || amount < 0))) {
      const value = Math.abs(amount);
      const last = items[items.length - 1];
      // Under an item, before the subtotal: that item was cheaper.
      if (!inSummary && hasSubtotal && last && value <= last.line_total) {
        last.line_total -= value;
        last.unit_price = last.line_total / last.quantity;
      } else if (value > 0) {
        discounts.push({ label: readable(cleanName(label)), amount: value });
      }
    } else if (TOTAL.test(label)) {
      if (!NOT_A_TOTAL.test(label) && amount > 0) {
        totals.push({ value: amount, grand: GRAND.test(label), chargesBefore: charges.length + discounts.length });
        if (items.length > 0) inSummary = true;
      }
    } else if ((TAX.test(label) || SERVICE.test(label) || OTHER.test(label)) && items.length > 0) {
      const kind = TAX.test(label) ? "tax" : SERVICE.test(label) ? "service" : "other";
      if (amount > 0) charges.push({ label: cleanName(label), kind, amount, rate_percent: rate(label) });
      inSummary = true;
    } else if (!inSummary && !HEADER.test(label) && !DATE_OR_TIME.test(line)) {
      const last = items[items.length - 1];
      if (/^\+/.test(label) && last && amount > 0) {
        last.name = `${last.name} + ${cleanName(label)}`.slice(0, 80);
        last.line_total += amount;
        last.unit_price = last.line_total / last.quantity;
      } else {
        const item = toItem(label, amounts);
        if (item) items.push(item);
      }
    }
  }

  // "Total" above the tax lines is really a subtotal; the last one is what gets paid.
  const grand = totals.filter((t) => t.grand).at(-1) ?? totals.at(-1) ?? null;
  const first = totals[0];
  if (subtotal === null && first && grand && first !== grand && grand.chargesBefore > first.chargesBefore) {
    subtotal = first.value;
  }

  return {
    is_receipt: items.length > 0,
    merchant,
    currency: "IDR",
    items,
    subtotal,
    charges: inclusive ? charges.filter((c) => c.kind !== "tax") : charges,
    discounts,
    rounding,
    total: grand?.value ?? null,
    prices_include_tax: inclusive,
    unreadable_notes: [],
  };
}
