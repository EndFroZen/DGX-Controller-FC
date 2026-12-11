import { connection, type NextRequest } from "next/server";
import { getDb, LOCAL_HOST } from "@/lib/db";

const RANGES: Record<string, number> = {
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "6h": 6 * 60 * 60_000,
  "24h": 24 * 60 * 60_000,
  "7d": 7 * 24 * 60 * 60_000,
  "30d": 30 * 24 * 60 * 60_000,
};
const MAX_POINTS = 300;

export async function GET(req: NextRequest) {
  await connection();
  const range = req.nextUrl.searchParams.get("range") ?? "1h";
  const host = req.nextUrl.searchParams.get("host") ?? LOCAL_HOST;
  const span = RANGES[range] ?? RANGES["1h"];
  const now = Date.now();
  const from = now - span;
  // Average samples into buckets so every range returns at most MAX_POINTS rows.
  const bucket = Math.max(5000, Math.ceil(span / MAX_POINTS));
  const db = getDb();

  const system = db
    .prepare(
      `SELECT (ts / :b) * :b AS ts,
              AVG(cpu_util) cpu_util, AVG(cpu_temp) cpu_temp,
              AVG(mem_used) mem_used, MAX(mem_total) mem_total,
              AVG(swap_used) swap_used, AVG(load1) load1,
              AVG(net_rx) net_rx, AVG(net_tx) net_tx
       FROM system_metrics WHERE host = :host AND ts >= :from
       GROUP BY ts / :b ORDER BY 1`,
    )
    .all({ b: bucket, from, host });

  const gpu = db
    .prepare(
      `SELECT (ts / :b) * :b AS ts, gpu_index,
              AVG(util) util, AVG(temp) temp, AVG(power) power,
              AVG(sm_clock) sm_clock, AVG(mem_used) mem_used
       FROM gpu_metrics WHERE host = :host AND ts >= :from
       GROUP BY ts / :b, gpu_index ORDER BY 1`,
    )
    .all({ b: bucket, from, host });

  const count = db
    .prepare("SELECT COUNT(*) n, MIN(ts) first FROM system_metrics WHERE host = ?")
    .get(host) as { n: number; first: number | null };

  return Response.json({ host, range, from, to: now, bucket, system, gpu, stored: count });
}
