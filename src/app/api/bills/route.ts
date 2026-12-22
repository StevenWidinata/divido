import { z } from "zod/v4";
import { createBill } from "@/lib/server/bills";
import { clientKey, limitWrites, rejectBots } from "@/lib/server/guard";
import { fail, readJson, serverError } from "@/lib/server/http";
import { SnapshotSchema } from "@/lib/shared";

const Body = z.object({ snapshot: SnapshotSchema, paid: z.array(z.string().min(1).max(64)).max(30).optional() });

/** Save a bill and return its link slug and the creator's edit token. */
export async function POST(request: Request) {
  try {
    const blocked = (await rejectBots()) ?? (await limitWrites("share", clientKey(request), 30));
    if (blocked) return blocked;
    const parsed = Body.safeParse(await readJson(request));
    if (!parsed.success) return fail(400, "Data tagihan tidak valid.");
    const { slug, editToken } = await createBill(parsed.data.snapshot, parsed.data.paid);
    return Response.json({ slug, editToken }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (e) {
    return serverError(e, "POST /api/bills");
  }
}
