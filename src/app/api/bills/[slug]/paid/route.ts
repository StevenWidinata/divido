import { z } from "zod/v4";
import { setPaid } from "@/lib/server/bills";
import { clientKey, limitWrites, rejectBots } from "@/lib/server/guard";
import { fail, readJson, serverError } from "@/lib/server/http";
import { SLUG_RE } from "@/lib/shared";

const Body = z.object({ personId: z.string().min(1).max(64), paid: z.boolean() });

/** Tick or untick "sudah transfer" for one person. Anyone with the link may. */
export async function POST(request: Request, ctx: RouteContext<"/api/bills/[slug]/paid">) {
  const { slug } = await ctx.params;
  if (!SLUG_RE.test(slug)) return fail(404, "Tagihan tidak ditemukan.");
  try {
    const blocked = (await rejectBots()) ?? (await limitWrites("paid", clientKey(request), 120));
    if (blocked) return blocked;
    const parsed = Body.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, "Permintaan tidak valid.");
    const result = await setPaid(slug, parsed.data.personId, parsed.data.paid);
    if (result === "not_found") return fail(404, "Tagihan tidak ditemukan atau sudah kedaluwarsa.");
    if (result === "unknown_person") return fail(400, "Nama ini tidak ada di tagihan.");
    return new Response(null, { status: 204 });
  } catch (e) {
    return serverError(e, "POST /api/bills/[slug]/paid");
  }
}
