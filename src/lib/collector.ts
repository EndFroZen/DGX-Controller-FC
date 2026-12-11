import { collect, type Sample } from "../../agent/metrics.mjs";
import { getDb, LOCAL_HOST } from "./db";

export type { GpuSample, SystemSample, GpuProcess, Sample } from "../../agent/metrics.mjs";

const INTERVAL_MS = Number(process.env.DGX_SAMPLE_INTERVAL_MS ?? 5000);
const RETENTION_DAYS = Number(process.env.DGX_RETENTION_DAYS ?? 30);
// Set DGX_LOCAL_COLLECTOR=0 when the server's own machine shouldn't be monitored.
const LOCAL_ENABLED = process.env.DGX_LOCAL_COLLECTOR !== "0";

export type Snapshot = Sample & { ts: number; hostname: string };
export type HostSummary = {
  host: string;
  last_seen: number;
  local: boolean;
  gpu: string | null;
  gpu_util: number | null;
  cpu_util: number | null;
};

// ---- validation of samples sent by agents -----------------------------------

export const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const n0 = (v: unknown): number => n(v) ?? 0;
const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown, max: number): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x) => x && typeof x === "object").slice(0, max) : [];

/** Keeps only the known fields, with the right types, of a sample from the network. */
export function parseSample(body: unknown): Sample | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const s = b.system as Record<string, unknown> | undefined;
  if (!s || typeof s !== "object") return null;
  return {
    cpus: n0(b.cpus),
    system: {
      cpu_util: n(s.cpu_util), cpu_temp: n(s.cpu_temp),
      mem_used: n0(s.mem_used), mem_total: n0(s.mem_total),
      swap_used: n0(s.swap_used), swap_total: n0(s.swap_total),
      disk_used: n0(s.disk_used), disk_total: n0(s.disk_total),
      load1: n0(s.load1), load5: n0(s.load5), load15: n0(s.load15),
      net_rx: n(s.net_rx), net_tx: n(s.net_tx),
    },
    gpus: list(b.gpus, 64).map((x) => ({
      gpu_index: n0(x.gpu_index), name: str(x.name), temp: n(x.temp), util: n(x.util),
      mem_util: n(x.mem_util), mem_used: n(x.mem_used), mem_total: n(x.mem_total),
      power: n(x.power), power_limit: n(x.power_limit), sm_clock: n(x.sm_clock),
    })),
    processes: list(b.processes, 1000).map((p) => ({
      pid: n0(p.pid), name: str(p.name, 500), used_memory: n(p.used_memory),
    })),
  };
}

// ---- storage -----------------------------------------------------------------

/** Stores one sample of `host`, stamped with the server's clock. */
export function storeSample(host: string, sample: Sample, ts = Date.now()) {
  const { system, gpus, processes } = sample;
  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT OR REPLACE INTO system_metrics
       (host,ts,cpu_util,cpu_temp,mem_used,mem_total,swap_used,swap_total,disk_used,disk_total,load1,load5,load15,net_rx,net_tx)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      host, ts, system.cpu_util, system.cpu_temp, system.mem_used, system.mem_total, system.swap_used,
      system.swap_total, system.disk_used, system.disk_total, system.load1, system.load5,
      system.load15, system.net_rx, system.net_tx,
    );
    const gs = db.prepare(
      `INSERT OR REPLACE INTO gpu_metrics
       (host,ts,gpu_index,name,temp,util,mem_util,mem_used,mem_total,power,power_limit,sm_clock)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    for (const x of gpus)
      gs.run(host, ts, x.gpu_index, x.name, x.temp, x.util, x.mem_util, x.mem_used, x.mem_total, x.power, x.power_limit, x.sm_clock);
    const ps = db.prepare(
      "INSERT OR REPLACE INTO gpu_processes (host,ts,pid,name,used_memory) VALUES (?,?,?,?,?)",
    );
    for (const p of processes) ps.run(host, ts, p.pid, p.name, p.used_memory);
    const snap: Snapshot = { ts, hostname: host, ...sample };
    db.prepare("INSERT OR REPLACE INTO hosts (host,last_seen,snapshot) VALUES (?,?,?)").run(
      host, ts, JSON.stringify(snap),
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function latestSnapshot(host = LOCAL_HOST): Snapshot | undefined {
  const row = getDb().prepare("SELECT snapshot FROM hosts WHERE host = ?").get(host) as
    | { snapshot: string }
    | undefined;
  return row ? (JSON.parse(row.snapshot) as Snapshot) : undefined;
}

export function listHosts(): HostSummary[] {
  const rows = getDb().prepare("SELECT host, last_seen, snapshot FROM hosts ORDER BY host").all() as {
    host: string;
    last_seen: number;
    snapshot: string;
  }[];
  return rows
    .map((r) => {
      const s = JSON.parse(r.snapshot) as Snapshot;
      return {
        host: r.host,
        last_seen: r.last_seen,
        local: r.host === LOCAL_HOST,
        gpu: s.gpus[0]?.name ?? null,
        gpu_util: s.gpus[0]?.util ?? null,
        cpu_util: s.system.cpu_util,
      };
    })
    .sort((a, b) => Number(b.local) - Number(a.local)); // server's own machine first
}

function prune() {
  const cutoff = Date.now() - RETENTION_DAYS * 86_400_000;
  const db = getDb();
  for (const t of ["system_metrics", "gpu_metrics", "gpu_processes"])
    db.prepare(`DELETE FROM ${t} WHERE ts < ?`).run(cutoff);
}

// ---- sampling loop for the server's own machine ------------------------------

const g = globalThis as unknown as { __dgxTimer?: NodeJS.Timeout };

export function startCollector() {
  if (g.__dgxTimer) return;
  let busy = false;
  let ticks = 0;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      if (LOCAL_ENABLED) storeSample(LOCAL_HOST, await collect());
      if (ticks++ % 720 === 0) prune(); // about once an hour at 5 s
    } catch (e) {
      console.error("[dgx-collector] sample failed:", e);
    } finally {
      busy = false;
    }
  };
  void tick();
  g.__dgxTimer = setInterval(tick, INTERVAL_MS);
  console.log(
    `[dgx-collector] ${LOCAL_ENABLED ? `sampling "${LOCAL_HOST}" every ${INTERVAL_MS} ms` : "local sampling off"}, keeping ${RETENTION_DAYS} days`,
  );
}
