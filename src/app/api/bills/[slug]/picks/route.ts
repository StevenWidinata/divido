import { z } from "zod/v4";
import { savePicks } from "@/lib/server/bills";
import { clientKey, limitWrites, rejectBots } from "@/lib/server/guard";
import { fail, readJson, serverError } from "@/lib/server/http";
import { SLUG_RE } from "@/lib/shared";

const id = z.string().min(1).max(64);
const Body = z.object({
  personId: id,
  picks: z.record(id, z.number().int().min(0).max(100)).refine((p) => Object.keys(p).length <= 150),
  join: z.array(id).max(150).default([]),
});

/** What one person had, replacing what they picked before. Anyone with the link may, while the creator allows it. */
export async function POST(request: Request, ctx: RouteContext<"/api/bills/[slug]/picks">) {
  const { slug } = await ctx.params;
  if (!SLUG_RE.test(slug)) return fail(404, "Tagihan tidak ditemukan.");
  try {
    // A whole table often shares one restaurant wifi address, and every tap is a save.
    const blocked = (await rejectBots()) ?? (await limitWrites("picks", clientKey(request), 1200));
    if (blocked) return blocked;
    const parsed = Body.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, "Permintaan tidak valid.");
    const result = await savePicks(slug, parsed.data.personId, parsed.data.picks, parsed.data.join);
    if (result === "not_found") return fail(404, "Tagihan tidak ditemukan atau sudah kedaluwarsa.");
    if (result === "locked") return fail(409, "Tagihan sudah dikunci, jadi pilihan tidak bisa diubah lagi.");
    if (result === "closed") return fail(409, "Tagihan ini sudah tidak bisa dipilih sendiri. Tanya yang membagikan.");
    if (result === "paid") return fail(409, "Sudah ditandai transfer, jadi pilihannya dikunci. Batalkan dulu tandanya.");
    if (result === "unknown_person") return fail(400, "Nama ini tidak ada di tagihan.");
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return serverError(e, "POST /api/bills/[slug]/picks");
  }
}
