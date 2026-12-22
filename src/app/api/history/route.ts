import { requestUser } from "@/lib/server/auth";
import { decodeCursor, listBills } from "@/lib/server/history";
import { fail, serverError } from "@/lib/server/http";

/** This browser's bill history, a page at a time, and who still owes. */
export async function GET(request: Request) {
  try {
    const userId = await requestUser(request);
    if (!userId) return fail(401, "Sesi riwayat tidak berlaku.");
    const cursor = decodeCursor(new URL(request.url).searchParams.get("cursor"));
    if (cursor === undefined) return fail(400, "Permintaan tidak valid.");
    const page = await listBills(userId, cursor);
    return Response.json(page, { headers: { "cache-control": "private, no-store" } });
  } catch (e) {
    return serverError(e, "GET /api/history");
  }
}
