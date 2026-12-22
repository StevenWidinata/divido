import { describe, expect, it } from "vitest";
import { checkReceipt } from "../receipt";
import { receiptFromText } from "../receipt-text";

const brief = (text: string) => {
  const r = receiptFromText(text);
  return { r, items: r.items.map((i) => [i.name, i.quantity, i.line_total]), check: checkReceipt(r) };
};

describe("receiptFromText", () => {
  it("reads a plain restaurant receipt and ignores the cash lines", () => {
    const { r, items, check } = brief(`WARUNG SEDERHANA
Jl. Melati No. 5
Telp 021-5551200
23/12/2026 12:30
2 x Nasi Goreng 50.000
1 x Es Teh Manis 8.000
1 x Mie Ayam 22.000
Subtotal 80.000
PB1 10% 8.000
Service 5% 4.000
TOTAL 92.000
Tunai 100.000
Kembali 8.000`);
    expect(r.merchant).toBe("Warung Sederhana");
    expect(items).toEqual([
      ["Nasi Goreng", 2, 50000],
      ["Es Teh Manis", 1, 8000],
      ["Mie Ayam", 1, 22000],
    ]);
    expect(r.charges.map((c) => [c.kind, c.amount, c.rate_percent])).toEqual([
      ["tax", 8000, 10],
      ["service", 4000, 5],
    ]);
    expect(r.total).toBe(92000);
    expect(check.ok).toBe(true);
  });

  it("joins a name with the quantity and price on the next line", () => {
    const { items, check } = brief(`KOPI TUKU
Es Kopi Susu
2 x 18.000 36.000
Roti Bakar
1 @ 15,000
Total Rp 51.000`);
    expect(items).toEqual([
      ["Es Kopi Susu", 2, 36000],
      ["Roti Bakar", 1, 15000],
    ]);
    expect(check.ok).toBe(true);
  });

  it("reads name, qty, unit price and total columns", () => {
    const { items } = brief(`Ayam Geprek 3 17.000 51.000
Level 5 Mie Pedas 12.000 12.000
Total 63.000`);
    expect(items).toEqual([
      ["Ayam Geprek", 3, 51000],
      ["Level 5 Mie Pedas", 1, 12000],
    ]);
  });

  it("treats a first Total above the tax as the subtotal", () => {
    const { r, check } = brief(`Soto 30.000
Total 30.000
Pajak 3.000
Pembulatan -500
Grand Total 32.500
QRIS 32.500`);
    expect([r.subtotal, r.total, r.rounding]).toEqual([30000, 32500, -500]);
    expect(check.ok).toBe(true);
  });

  it("takes an item discount off the item and a bill discount off the bill", () => {
    const { r, items, check } = brief(`Pizza 100.000
Disc 20% -20.000
Cola 15.000
Subtotal 95.000
Voucher 10.000
Total 85.000`);
    expect(items).toEqual([
      ["Pizza", 1, 80000],
      ["Cola", 1, 15000],
    ]);
    expect(r.discounts).toEqual([{ label: "Voucher", amount: 10000 }]);
    expect(check.ok).toBe(true);
  });

  it("keeps a promo menu as an item, and adds toppings to the item above", () => {
    const { items } = brief(`Paket Promo Ayam 25.000
Boba Milk Tea 20.000
+ Extra Boba 4.000
Total 49.000`);
    expect(items).toEqual([
      ["Paket Promo Ayam", 1, 25000],
      ["Boba Milk Tea + Extra Boba", 1, 24000],
    ]);
  });

  it("copes with decimals, plain digits, letter mix-ups and tax already included", () => {
    const { r, items, check } = brief(`Bakso Urat 25.O00
Es Jeruk 10000
Kerupuk 5.000,00
Total 40.000
Harga sudah termasuk pajak 10%`);
    expect(items.map((i) => i[2])).toEqual([25000, 10000, 5000]);
    expect(r.prices_include_tax).toBe(true);
    expect(check.ok).toBe(true);
  });

  it("reads a rounding of a few rupiah and a misread PB1", () => {
    const { r, check } = brief(`Soto 173.000
Service 5% 8.650
PBl1 10% 18.165
Pembulatan -15
srand Total 199.800`);
    expect(r.rounding).toBe(-15);
    expect(r.charges.map((c) => c.kind)).toEqual(["service", "tax"]);
    expect(check.ok).toBe(true);
  });

  it("never takes the item count or phone number for money", () => {
    const { r, items } = brief(`Telp 08123456700
Order 1500
Bakmi 30.000
Total Item 1.000
Total 30.000`);
    expect(items).toEqual([["Bakmi", 1, 30000]]);
    expect(r.total).toBe(30000);
  });

  it("says so when there is no receipt", () => {
    expect(receiptFromText("kucing lucu di taman\nhalo").is_receipt).toBe(false);
    expect(receiptFromText("").is_receipt).toBe(false);
  });
});
