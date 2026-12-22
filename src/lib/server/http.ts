import "server-only";
import { unstable_rethrow } from "next/navigation";
import { NotConfiguredError } from "./bills";

const MAX_BODY = 96 * 1024;

/** Parse a small JSON body, refusing anything oversized. */
export async function readJson(request: Request): Promise<unknown> {
  // JSON only: a cross-site <form> can't send this content type without a CORS preflight.
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) throw new BodyError("bad_type");
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY) throw new BodyError("too_large");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new BodyError("too_large");
  try {
    return JSON.parse(text);
  } catch {
    throw new BodyError("invalid_json");
  }
}

export class BodyError extends Error {}

export function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
}

/** Turn an unexpected error into a response without leaking internals. */
export function serverError(e: unknown, where: string) {
  // Next's own signals (like "this route is dynamic" while prerendering) aren't errors.
  unstable_rethrow(e);
  if (e instanceof BodyError) {
    return fail(e.message === "too_large" ? 413 : e.message === "bad_type" ? 415 : 400, "Data tagihan tidak valid.");
  }
  if (e instanceof NotConfiguredError) {
    console.error(`${where}: database not configured`);
    return fail(503, "Link belum bisa dibuat karena database belum diatur.");
  }
  console.error(`${where}:`, e);
  return fail(502, "Gagal menyimpan tagihan. Coba lagi sebentar lagi.");
}
