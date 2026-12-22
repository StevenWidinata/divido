import "server-only";
import { createHash } from "node:crypto";
import { checkBotId } from "botid/server";
import { db } from "./bills";

/**
 * Abuse protection for the API: Vercel BotID on the endpoints the app's own
 * pages call, and fixed-window rate limits kept in Postgres.
 */

type Rule = { key: string; window: number; max: number };

const HOUR = 3600;
const DAY = 86400;

const envInt = (name: string, fallback: number) => {
  const v = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
};

/**
 * Who is asking, as a short hash: their IP address on Vercel (which sets
 * x-real-ip and overwrites any client-sent x-forwarded-for), or a user id.
 * Raw addresses are never stored.
 */
export function clientKey(request: Request) {
  const ip =
    request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  return hash(`ip:${ip}`);
}

const hash = (s: string) =>
  createHash("sha256")
    .update(`${process.env.RATE_LIMIT_SALT ?? "divido"}:${s}`)
    .digest("hex")
    .slice(0, 32);

export const userKey = (userId: string) => hash(`user:${userId}`);

const LIMIT_MESSAGES: [prefix: string, message: string][] = [
  ["scan:total", "Divido sedang ramai sekali hari ini, jadi scan ditutup sampai besok."],
  ["scan:day", "Batas scan harian untuk perangkat ini sudah tercapai. Coba lagi besok."],
  ["scan:hour", "Terlalu banyak scan dalam satu jam. Coba lagi sebentar lagi."],
];

function limitResponse(tripped: string, window: number) {
  const message =
    LIMIT_MESSAGES.find(([p]) => tripped.startsWith(p))?.[1] ?? "Terlalu banyak permintaan. Coba lagi sebentar lagi.";
  return Response.json(
    { error: message },
    { status: 429, headers: { "retry-after": String(window), "cache-control": "no-store" } },
  );
}

/** Count this request against the rules; a 429 response if one is over its limit. */
async function take(rules: Rule[]): Promise<Response | null> {
  const { data, error } = await db().rpc("take_rate_limits", { p_rules: rules });
  if (error) throw error;
  if (typeof data !== "string" || !data) return null;
  const rule = rules.find((r) => r.key === data);
  return limitResponse(data, rule?.window ?? HOUR);
}

/**
 * Receipt scans cost money on the Claude API: per device per hour and per day,
 * then one total for the whole app per day. Fails closed: if the counters
 * can't be reached, no scan runs.
 */
export async function limitScan(request: Request): Promise<Response | null> {
  const who = clientKey(request);
  try {
    return await take([
      { key: `scan:hour:${who}`, window: HOUR, max: envInt("SCAN_LIMIT_PER_HOUR", 10) },
      { key: `scan:day:${who}`, window: DAY, max: envInt("SCAN_LIMIT_PER_DAY", 30) },
      { key: "scan:total", window: DAY, max: envInt("SCAN_LIMIT_TOTAL_PER_DAY", 200) },
    ]);
  } catch (e) {
    console.error("limitScan: counters unavailable", e);
    return Response.json({ error: "Scan sedang tidak bisa dipakai. Coba lagi sebentar lagi." }, { status: 503 });
  }
}

/** Generous limits for cheap writes, just to stop floods. */
export function limitWrites(kind: string, key: string, perHour: number) {
  return take([{ key: `${kind}:${key}`, window: HOUR, max: perHour }]);
}

/**
 * Vercel BotID: the page's script proves a real browser made the request.
 * Only on Vercel; locally (and in tests) there is no BotID service to ask.
 */
export async function rejectBots(): Promise<Response | null> {
  if (!process.env.VERCEL) return null;
  const { isBot } = await checkBotId();
  if (!isBot) return null;
  return Response.json(
    { error: "Permintaan ditolak. Buka Divido dari browser lalu coba lagi." },
    { status: 403, headers: { "cache-control": "no-store" } },
  );
}
