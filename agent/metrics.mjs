// Reads one sample of this machine's GPU / CPU / RAM / disk / network.
// Plain Node (18.15+), no dependencies: used by the web server for its own
// machine and by dgx-agent.mjs on every other machine.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";

const run = promisify(execFile);

/** @param {string | undefined} s */
const num = (s) => {
  if (s == null) return null;
  const v = Number(s.trim());
  return Number.isFinite(v) ? v : null; // "[N/A]" -> null
};

const csv = (stdout) =>
  stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split(",").map((x) => x.trim()));

async function readGpus() {
  try {
    const { stdout } = await run(
      "nvidia-smi",
      [
        "--query-gpu=index,name,temperature.gpu,utilization.gpu,utilization.memory,memory.used,memory.total,power.draw,power.limit,clocks.sm",
        "--format=csv,noheader,nounits",
      ],
      { timeout: 4000 },
    );
    const gpus = csv(stdout).map((c) => ({
      gpu_index: Number(c[0]),
      name: c[1],
      temp: num(c[2]),
      util: num(c[3]),
      mem_util: num(c[4]),
      mem_used: num(c[5]),
      mem_total: num(c[6]),
      power: num(c[7]),
      power_limit: num(c[8]),
      sm_clock: num(c[9]),
    }));
    const p = await run(
      "nvidia-smi",
      ["--query-compute-apps=pid,process_name,used_memory", "--format=csv,noheader,nounits"],
      { timeout: 4000 },
    );
    const procs = csv(p.stdout).map((c) => ({ pid: Number(c[0]), name: c[1], used_memory: num(c[2]) }));
    return { gpus, procs };
  } catch (err) {
    console.error("[dgx] nvidia-smi failed:", err.message);
    return { gpus: [], procs: [] };
  }
}

let prevCpu = null;
async function cpuUtil() {
  const first = (await fs.readFile("/proc/stat", "utf8")).split("\n")[0];
  const v = first.trim().split(/\s+/).slice(1).map(Number);
  const idle = v[3] + (v[4] ?? 0);
  const total = v.reduce((a, b) => a + b, 0);
  const prev = prevCpu;
  prevCpu = { idle, total };
  if (!prev || total === prev.total) return null;
  return (1 - (idle - prev.idle) / (total - prev.total)) * 100;
}

async function cpuTemp() {
  try {
    const zones = (await fs.readdir("/sys/class/thermal")).filter((z) => z.startsWith("thermal_zone"));
    const temps = await Promise.all(
      zones.map((z) =>
        fs
          .readFile(`/sys/class/thermal/${z}/temp`, "utf8")
          .then((t) => Number(t) / 1000)
          .catch(() => NaN),
      ),
    );
    const ok = temps.filter(Number.isFinite);
    return ok.length ? Math.max(...ok) : null;
  } catch {
    return null;
  }
}

async function memInfo() {
  const txt = await fs.readFile("/proc/meminfo", "utf8");
  const get = (k) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(txt)?.[1] ?? 0) / 1024;
  const total = get("MemTotal");
  const swapTotal = get("SwapTotal");
  return {
    mem_total: Math.round(total),
    mem_used: Math.round(total - get("MemAvailable")),
    swap_total: Math.round(swapTotal),
    swap_used: Math.round(swapTotal - get("SwapFree")),
  };
}

async function diskInfo() {
  const s = await fs.statfs("/");
  const gib = 1024 ** 3;
  const total = (s.blocks * s.bsize) / gib;
  const free = (s.bavail * s.bsize) / gib;
  return { disk_total: Math.round(total), disk_used: Math.round(total - free) };
}

let prevNet = null;
async function netRate() {
  const lines = (await fs.readFile("/proc/net/dev", "utf8")).split("\n").slice(2);
  let rx = 0;
  let tx = 0;
  for (const l of lines) {
    const [iface, rest] = l.split(":");
    if (!rest || iface.trim() === "lo") continue;
    const f = rest.trim().split(/\s+/).map(Number);
    rx += f[0];
    tx += f[8];
  }
  const t = Date.now();
  const prev = prevNet;
  prevNet = { rx, tx, t };
  if (!prev) return { net_rx: null, net_tx: null };
  const dt = (t - prev.t) / 1000;
  return { net_rx: Math.max(0, (rx - prev.rx) / dt), net_tx: Math.max(0, (tx - prev.tx) / dt) };
}

/** One sample of this machine. CPU % and network rates are null on the first call. */
export async function collect() {
  const [cpu, temp, mem, disk, net, { gpus, procs }] = await Promise.all([
    cpuUtil(),
    cpuTemp(),
    memInfo(),
    diskInfo(),
    netRate(),
    readGpus(),
  ]);
  const [load1, load5, load15] = os.loadavg();
  return {
    cpus: os.cpus().length,
    system: { cpu_util: cpu, cpu_temp: temp, ...mem, ...disk, load1, load5, load15, ...net },
    gpus,
    processes: procs,
  };
}
