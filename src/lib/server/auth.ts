import "server-only";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { db } from "./bills";

const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The Supabase Auth user behind a request, from its `Authorization: Bearer`
 * access token. The token's signature and expiry are checked (against the
 * project's signing keys, or by Supabase Auth itself for a symmetric key);
 * null if it is missing, forged or expired. Throws when the token couldn't be
 * checked at all (Auth unreachable), so that isn't mistaken for a bad token:
 * on a 401 the browser gives up its session.
 */
export async function requestUser(request: Request): Promise<string | null> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 4096 || !JWT_RE.test(token)) return null;
  const { data, error } = await db().auth.getClaims(token);
  if (error && (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500)) throw error;
  if (error || !data) return null;
  const { sub, role } = data.claims;
  if (role !== "authenticated" || typeof sub !== "string" || !UUID_RE.test(sub)) return null;
  return sub;
}
