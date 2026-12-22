import { BILL_ID_RE, SaveBody } from "@/lib/history";
import { requestUser } from "@/lib/server/auth";
import { HistoryFullError, UnknownUserError, deleteBill, loadBill, saveBill } from "@/lib/server/history";
import { limitWrites, rejectBots, userKey } from "@/lib/server/guard";
import { fail, readJson, serverError } from "@/lib/server/http";

const NO_STORE = { "cache-control": "private, no-store" };

/** One saved bill, to reopen it. */
export async function GET(request: Request, ctx: RouteContext<"/api/history/[id]">) {
  const { id } = await ctx.params;
  if (!BILL_ID_RE.test(id)) return fail(404, "Tagihan tidak ditemukan.");
  try {
    const userId = await requestUser(request);
    if (!userId) return fail(401, "Sesi riwayat tidak berlaku.");
    const session = await loadBill(userId, id);
    if (!session) return fail(404, "Tagihan tidak ditemukan.");
    return Response.json({ session }, { headers: NO_STORE });
  } catch (e) {
    return serverError(e, "GET /api/history/[id]");
  }
}

/** Save the current state of a bill. The id in the path must match the body. */
export async function PUT(request: Request, ctx: RouteContext<"/api/history/[id]">) {
  const { id } = await ctx.params;
  if (!BILL_ID_RE.test(id)) return fail(404, "Tagihan tidak ditemukan.");
  try {
    const userId = await requestUser(request);
    if (!userId) return fail(401, "Sesi riwayat tidak berlaku.");
    const blocked = (await rejectBots()) ?? (await limitWrites("history", userKey(userId), 600));
    if (blocked) return blocked;
    const parsed = SaveBody.safeParse(await readJson(request));
    if (!parsed.success || parsed.data.session.id.toLowerCase() !== id.toLowerCase()) {
      return fail(400, "Data tagihan tidak valid.");
    }
    await saveBill(userId, parsed.data.session);
    return new Response(null, { status: 204 });
  } catch (e) {
    if (e instanceof UnknownUserError) return fail(401, "Sesi riwayat tidak berlaku.");
    if (e instanceof HistoryFullError) return fail(409, "Riwayat sudah penuh. Hapus tagihan lama dulu.");
    return serverError(e, "PUT /api/history/[id]");
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/history/[id]">) {
  const { id } = await ctx.params;
  if (!BILL_ID_RE.test(id)) return fail(404, "Tagihan tidak ditemukan.");
  try {
    const userId = await requestUser(request);
    if (!userId) return fail(401, "Sesi riwayat tidak berlaku.");
    await deleteBill(userId, id);
    return new Response(null, { status: 204 });
  } catch (e) {
    return serverError(e, "DELETE /api/history/[id]");
  }
}
