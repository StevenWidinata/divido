import { z } from "zod/v4";
import { getBill, updateBill } from "@/lib/server/bills";
import { clientKey, limitWrites, rejectBots } from "@/lib/server/guard";
import { fail, readJson, serverError } from "@/lib/server/http";
import { SLUG_RE, SnapshotSchema } from "@/lib/shared";

/** A shared bill and who has paid. Anyone with the link may read it. */
export async function GET(_request: Request, ctx: RouteContext<"/api/bills/[slug]">) {
  const { slug } = await ctx.params;
  if (!SLUG_RE.test(slug)) return fail(404, "Tagihan tidak ditemukan.");
  try {
    const bill = await getBill(slug);
    if (!bill) return fail(404, "Tagihan tidak ditemukan atau sudah kedaluwarsa.");
    return Response.json(bill, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return serverError(e, "GET /api/bills/[slug]");
  }
}

const Body = z.object({ snapshot: SnapshotSchema });

/** Replace the snapshot. Needs the edit token the creator got when sharing. */
export async function PUT(request: Request, ctx: RouteContext<"/api/bills/[slug]">) {
  const { slug } = await ctx.params;
  if (!SLUG_RE.test(slug)) return fail(404, "Tagihan tidak ditemukan.");
  const token = request.headers.get("x-edit-token") ?? "";
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return fail(403, "Tidak boleh mengubah tagihan ini.");
  try {
    const blocked = (await rejectBots()) ?? (await limitWrites("share-edit", clientKey(request), 600));
    if (blocked) return blocked;
    const parsed = Body.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, "Data tagihan tidak valid.");
    const result = await updateBill(slug, token, parsed.data.snapshot);
    if (result === "not_found") return fail(404, "Tagihan tidak ditemukan atau sudah kedaluwarsa.");
    if (result === "forbidden") return fail(403, "Tidak boleh mengubah tagihan ini.");
    // Locking would drop a pick the creator hasn't seen: they take it in first, then lock again.
    if (result === "missed_picks") return fail(409, "Ada pilihan teman yang baru masuk.");
    return new Response(null, { status: 204 });
  } catch (e) {
    return serverError(e, "PUT /api/bills/[slug]");
  }
}
