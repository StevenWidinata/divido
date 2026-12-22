import { expect, it } from "vitest";
import { checkReceipt } from "../receipt";
import { receiptFromText } from "../receipt-text";

/** Small seeded generator, so a failing receipt can be reproduced from its seed. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = [
  "Nasi Goreng", "Es Teh Manis", "Ayam Bakar Madu", "Mie Level 5", "Kopi Susu", "Sate Ayam 10 Tusuk", "Tahu Isi",
  "Paket Promo Ayam", "Bakso Urat", "Jus Alpukat", "Paket Hemat 2", "Cah Kangkung", "Dimsum isi 4", "Tea Tarik",
  "Orderan Spesial", "Danau Toba Fish", "Cashew Chicken", "Carbonara", "Notella Toast", "Hpa An Noodle",
];

function make(seed: number) {
  const r = rng(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const sep = r() < 0.5 ? "." : ",";
  const rp = r() < 0.3 ? "Rp " : "";
  const cents = r() < 0.2 ? (sep === "." ? ",00" : ".00") : "";
  const f = (n: number) => rp + String(n).replace(/\B(?=(\d{3})+$)/g, sep) + cents;
  const layout = int(0, 3);
  const items = Array.from({ length: int(1, 8) }, () => {
    const quantity = int(1, 4);
    return { name: NAMES[int(0, NAMES.length - 1)], quantity, line_total: quantity * int(10, 300) * 500 };
  });
  const lines = ["WARUNG BU SRI", "Jl. Kenanga No. 8", "21/12/2026 19:42", "Meja 7"];
  for (const { name, quantity: q, line_total: t } of items) {
    if (layout === 0) lines.push(`${q} x ${name}   ${f(t)}`);
    if (layout === 1) lines.push(name, `${q} x ${f(t / q)}   ${f(t)}`);
    if (layout === 2) lines.push(`${name} x${q}   ${f(t)}`);
    if (layout === 3) lines.push(`${name} ${q} ${f(t / q)} ${f(t)}`);
  }
  const sub = items.reduce((a, i) => a + i.line_total, 0);
  const service = r() < 0.6 ? Math.round(sub * 0.05) : 0;
  const tax = r() < 0.7 ? Math.round((sub + service) * 0.1) : 0;
  const total = sub + service + tax;
  if (r() < 0.8) lines.push(`Subtotal ${f(sub)}`);
  if (service) lines.push(`Service 5% ${f(service)}`);
  if (tax) lines.push(`PB1 10% ${f(tax)}`);
  lines.push(`TOTAL ${f(total)}`, `Tunai ${f(total + 50000)}`, `Kembali ${f(50000)}`);
  return { text: lines.join("\n"), items, total, charges: [service, tax].filter(Boolean) };
}

it("reads back any receipt it is given, in every layout", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const want = make(seed);
    const got = receiptFromText(want.text);
    const about = `seed ${seed}\n${want.text}`;
    expect(got.items.map(({ name, quantity, line_total }) => ({ name, quantity, line_total })), about).toEqual(want.items);
    expect(got.charges.map((c) => c.amount), about).toEqual(want.charges);
    expect(got.total, about).toBe(want.total);
    expect(checkReceipt(got).ok, about).toBe(true);
  }
});

it("survives any garbage without inventing negative or broken amounts", () => {
  const alphabet = "0123456789.,x@-+()% RpkOoIl:/\nabcTOTALsubdiskon";
  for (let seed = 1; seed <= 3000; seed++) {
    const r = rng(seed);
    const text = Array.from({ length: Math.floor(r() * 200) }, () => alphabet[Math.floor(r() * alphabet.length)]).join("");
    const got = receiptFromText(text);
    for (const i of got.items) {
      expect(Number.isFinite(i.line_total) && i.line_total >= 0 && i.quantity > 0, `seed ${seed}\n${text}`).toBe(true);
    }
    expect(got.total === null || got.total > 0, `seed ${seed}\n${text}`).toBe(true);
  }
});
