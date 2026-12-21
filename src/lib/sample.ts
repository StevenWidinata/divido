import type { Bill } from "./bill";

/** The example receipt shown on the start screen. Its numbers add up. */
export const SAMPLE_BILL: Bill = {
  merchant: "RM Sambal Ijo Bu Ning",
  currency: "IDR",
  items: [
    { id: "s1", name: "Nasi Goreng Kampung", quantity: 2, lineTotal: 64000 },
    { id: "s2", name: "Ayam Bakar Madu", quantity: 1, lineTotal: 45000 },
    { id: "s3", name: "Bakmi Ayam Jamur", quantity: 1, lineTotal: 38000 },
    { id: "s4", name: "Es Teh Manis", quantity: 3, lineTotal: 24000 },
    { id: "s5", name: "Es Jeruk", quantity: 1, lineTotal: 12000 },
  ],
  charges: [
    { id: "s6", label: "Service 5%", kind: "service", amount: 9150 },
    { id: "s7", label: "PB1 10%", kind: "tax", amount: 19215 },
    { id: "s8", label: "Pembulatan", kind: "rounding", amount: -65 },
  ],
  printedTotal: 211300,
  pricesIncludeTax: false,
  notes: [],
  scannedAt: "2026-12-21T19:42:00+07:00",
};
