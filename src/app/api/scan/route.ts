import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod/v4";
import {
  ReceiptSchema,
  checkDistance,
  checkReceipt,
  type Receipt,
  type ReceiptCheck,
} from "@/lib/receipt";
import { limitScan, rejectBots } from "@/lib/server/guard";

export const maxDuration = 120;

const MODEL = process.env.SCAN_MODEL || "claude-opus-5-5";

// ~3.3 MB of image after base64; the client sends well under this.
const MAX_BASE64_LENGTH = 4_400_000;

const BodySchema = z.object({
  image: z
    .string()
    .min(100)
    .max(MAX_BASE64_LENGTH)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "image must be base64"),
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
});

const SYSTEM = `You read photos of restaurant, cafe and food-court receipts, mostly from Indonesia, and return their contents as data for splitting the bill between friends. People will pay exactly what you read, so the accuracy of every digit matters more than anything else.

Numbers
- Indonesian receipts use "." or "," as thousands separators: "25.000", "25,000" and "25.000,00" all mean 25000. Rupiah amounts have no cents; a trailing ",00" or ".00" is zero decimals. Other currencies keep their normal decimals.
- currency is the ISO code: "IDR" for Rp.

Items
- One entry per ordered line. quantity comes from "2 x", "2x", "x2", "2 @ 15.000" or a qty column; 1 when none is printed.
- line_total is the amount printed for that line (quantity × unit price). If only the unit price and quantity are printed, compute it. unit_price is the per-unit price when printed or computable, else null.
- Add-ons printed under an item ("+ Extra keju 5.000", "Topping boba 4.000") belong to that item: add their price to its line_total and mention them briefly in its name. Lines without a price that are only preparation notes ("less sugar", "pedas") are dropped.
- A discount printed directly under one item ("Disc 20% -5.000") reduces that item's line_total. A discount on the whole bill (voucher, promo, member) goes in discounts as a positive amount.
- Names: keep the receipt's wording in readable case. Expand an abbreviation only when you are sure ("NS GRG" -> "Nasi Goreng"), otherwise keep it as printed.

Charges, tax and totals
- Charges added on top of the subtotal: tax (PB1, PBJT, PPN, Pajak, Pajak Restoran, Tax, VAT) is kind "tax"; service (Service, Service Charge, SC, Pelayanan) is kind "service"; anything else added (packaging, takeaway, delivery, card surcharge) is kind "other". Put the printed percentage in rate_percent, or null.
- If the receipt says prices already include tax ("harga termasuk pajak", "incl. PB1", "Tax included", or an inclusive tax line shown under the total), set prices_include_tax to true and do not add that tax to charges.
- rounding is the "Pembulatan" / "Rounding" line, negative when it lowers the bill, 0 when there is none.
- subtotal is the printed subtotal before charges, or null if none is printed.
- total is the final amount to pay (Total, Grand Total, Total Bayar, Jumlah Tagihan). It is never the cash handed over (Tunai, Cash, Bayar, Debit) or the change (Kembali, Kembalian).
- Ignore payment lines, change, points, table, cashier and order numbers, and repeated summary lines.

Checking
- Before you answer, check that the line_totals add up to the subtotal (when printed) and that subtotal + charges − discounts + rounding equals the total. If they don't, look again at the digits that are easy to confuse on thermal paper: 3/8, 5/6, 1/7, 0/8/9, a dropped or doubled zero, and a quantity read as part of a price.
- Never invent or drop items just to make the totals match. If a line is unreadable (blur, fold, glare, torn), give your best reading and add a short note in Indonesian to unreadable_notes naming the line.
- If more than one receipt is in the photo, read the most complete one. If the photo is not a receipt or bill, set is_receipt to false and leave the lists empty.
- merchant is the restaurant name as printed, or null.`;

function describeMismatch(check: ReceiptCheck) {
  const parts: string[] = [];
  if (check.subtotalDiff !== 0 && check.printedSubtotal != null) {
    parts.push(
      `the line_totals add up to ${check.itemsSum} but the subtotal you read is ${check.printedSubtotal}`,
    );
  }
  if (check.totalDiff !== 0 && check.printedTotal != null) {
    parts.push(
      `items + charges − discounts + rounding = ${check.computedTotal} but the total you read is ${check.printedTotal}`,
    );
  }
  return parts.join("; and ");
}

type Reading = { receipt: Receipt; check: ReceiptCheck };

async function read(
  client: Anthropic,
  image: z.infer<typeof BodySchema>,
  effort: "medium" | "high",
  previous?: Reading,
): Promise<Reading> {
  const instruction = previous
    ? `A first reading of this receipt did not add up: ${describeMismatch(previous.check)}. Here is that reading:\n${JSON.stringify(previous.receipt)}\n\nRead the photo again from scratch, line by line, and return the corrected receipt. If the receipt itself really doesn't add up, return what is printed.`
    : "Read this receipt.";

  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    output_config: {
      effort,
      format: betaZodOutputFormat(ReceiptSchema),
    },
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: image.mediaType,
              data: image.image,
            },
          },
          { type: "text", text: instruction },
        ],
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    throw new ScanError(422, "Foto ini tidak bisa dibaca. Coba foto struk yang lain.");
  }
  if (response.stop_reason === "max_tokens" || !response.parsed_output) {
    throw new ScanError(502, "Struknya terlalu panjang untuk dibaca sekali. Coba foto lagi lebih dekat.");
  }
  const receipt = response.parsed_output;
  return { receipt, check: checkReceipt(receipt) };
}

class ScanError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function POST(request: Request) {
  // JSON only: a cross-site <form> can't send this content type without a CORS preflight.
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return Response.json({ error: "Gambarnya tidak terbaca. Pilih foto JPG, PNG atau WebP." }, { status: 415 });
  }
  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await request.json());
  } catch {
    return Response.json(
      { error: "Gambarnya tidak terbaca. Pilih foto JPG, PNG atau WebP." },
      { status: 400 },
    );
  }

  // Not set up yet: say so before counting anything against the limits.
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json(
      { error: "Scan belum diaktifkan di server ini.." },
      { status: 503 },
    );
  }
  const blocked = (await rejectBots()) ?? (await limitScan(request));
  if (blocked) return blocked;

  const client = new Anthropic({ timeout: 100_000, maxRetries: 1 });

  try {
    let reading = await read(client, body, "medium");
    let attempts = 1;

    if (!reading.receipt.is_receipt) {
      return Response.json(
        { error: "Ini sepertinya bukan struk. Foto struknya dari atas, seluruh kertas masuk ke frame." },
        { status: 422 },
      );
    }

    // The numbers don't add up: read once more, harder, and keep the better one.
    if (!reading.check.ok) {
      try {
        const second = await read(client, body, "high", reading);
        attempts = 2;
        if (second.receipt.is_receipt && checkDistance(second.check) <= checkDistance(reading.check)) {
          reading = second;
        }
      } catch (e) {
        // Keep the first reading; the client shows the mismatch for a quick fix.
        console.warn("second read failed", e);
      }
    }

    return Response.json({ ...reading, attempts });
  } catch (e) {
    if (e instanceof ScanError) {
      return Response.json({ error: e.message }, { status: e.status });
    }
    if (e instanceof Anthropic.AuthenticationError) {
      console.error("scan: Anthropic credentials missing or invalid");
      return Response.json(
        { error: "Server belum diatur untuk membaca struk (kunci API tidak valid)." },
        { status: 500 },
      );
    }
    if (e instanceof Anthropic.RateLimitError) {
      return Response.json(
        { error: "Lagi banyak yang scan. Tunggu sebentar lalu coba lagi." },
        { status: 429 },
      );
    }
    if (e instanceof Anthropic.APIConnectionTimeoutError) {
      return Response.json(
        { error: "Membaca struk terlalu lama. Coba lagi." },
        { status: 504 },
      );
    }
    if (e instanceof Anthropic.APIError) {
      console.error("scan: API error", e.status, e.message);
      return Response.json(
        { error: "Gagal membaca struk. Coba lagi sebentar lagi." },
        { status: 502 },
      );
    }
    // Anthropic client couldn't find any credentials at all.
    console.error("scan: unexpected error", e);
    return Response.json(
      { error: "Server belum diatur untuk membaca struk." },
      { status: 500 },
    );
  }
}
