import { z } from "zod/v4";
import { createBill } from "@/lib/server/bills";
import { fail, readJson, serverError } from "@/lib/server/http";
import { SnapshotSchema } from "@/lib/shared";

const Body = z.object({ snapshot: SnapshotSchema });

/** Save a bill and return its link slug and the creator's edit token. */
export async function POST(request: Request) {
  try {
    const parsed = Body.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, "Data tagihan tidak valid.");
    const { slug, editToken } = await createBill(parsed.data.snapshot);
    return Response.json({ slug, editToken }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (e) {
    return serverError(e, "POST /api/bills");
  }
}
