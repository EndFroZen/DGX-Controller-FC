"use client";

import { useCallback, useEffect, useState } from "react";
import LineChart from "./LineChart";
import { ActivityIcon, GaugeIcon, ListIcon, SidebarIcon, SparkIcon } from "./icons";

type Snapshot = {
  ts: number;
  hostname: string;
  cpus: number;
  system: {
    cpu_util: number | null;
    cpu_temp: number | null;
    mem_used: number;
    mem_total: number;
    swap_used: number;
    swap_total: number;
    disk_used: number;
    disk_total: number;
    load1: number;
    load5: number;
    load15: number;
    net_rx: number | null;
    net_tx: number | null;
  };
  gpus: {
    gpu_index: number;
    name: string;
    temp: number | null;
    util: number | null;
    power: number | null;
    power_limit: number | null;
    sm_clock: number | null;
  }[];
  processes: { pid: number; name: string; used_memory: number | null }[];
};

type HostSummary = {
  host: string;
  last_seen: number;
  local: boolean;
  gpu: string | null;
  gpu_util: number | null;
  cpu_util: number | null;
};

type Row = Record<string, number | null> & { ts: number };
type History = {
  from: number;
  to: number;
  system: Row[];
  gpu: (Row & { gpu_index: number })[];
  stored: { n: number; first: number | null };
};

const RANGES = [
  ["15m", "15 นาที"],
  ["1h", "1 ชม."],
  ["6h", "6 ชม."],
  ["24h", "24 ชม."],
  ["7d", "7 วัน"],
  ["30d", "30 วัน"],
] as const;
type Range = (typeof RANGES)[number][0];
const POLL_MS = 5000;

type Status = "good" | "warning" | "critical";
const STATUS: Record<Status, { icon: string; label: string }> = {
  good: { icon: "●", label: "ปกติ" },
  warning: { icon: "▲", label: "ร้อน" },
  critical: { icon: "■", label: "ร้อนเกิน" },
};
const tempStatus = (t?: number | null): Status | undefined =>
  t == null ? undefined : t >= 85 ? "critical" : t >= 75 ? "warning" : "good";

const fmt = (v: number | null | undefined, d: number) => (v == null ? "—" : v.toFixed(d));
const gib = (mib?: number | null, d = 1) => (mib == null ? "—" : (mib / 1024).toFixed(d));
const mbps = (b?: number | null) => (b == null ? "—" : (b / 1048576).toFixed(2));

// ---------------------------------------------------------------------------

export default function Dashboard() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [hist, setHist] = useState<History | null>(null);
  const [range, setRange] = useState<Range>("1h");
  const [view, setView] = useState<"chart" | "table">("chart");
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [hosts, setHosts] = useState<HostSummary[]>([]);
  const [host, setHost] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const h = await fetch("/api/hosts", { cache: "no-store" });
      const list: HostSummary[] = h.ok ? (await h.json()).hosts : [];
      setHosts(list);
      // Keep the chosen machine; otherwise the one remembered from last visit, else the first.
      const saved = host ?? localStorage.getItem("dgx-host");
      const cur = list.find((x) => x.host === saved)?.host ?? list[0]?.host ?? null;
      if (cur !== host) setHost(cur);
      if (!cur) {
        setNow(Date.now());
        setError("ยังไม่มีข้อมูล รอเก็บครั้งแรก…");
        return;
      }
      const q = `host=${encodeURIComponent(cur)}`;
      const [a, b] = await Promise.all([
        fetch(`/api/metrics/latest?${q}`, { cache: "no-store" }),
        fetch(`/api/metrics/history?${q}&range=${range}`, { cache: "no-store" }),
      ]);
      if (a.ok) setSnap(await a.json());
      if (b.ok) setHist(await b.json());
      setNow(Date.now());
      setError(a.ok ? null : "ยังไม่มีข้อมูล รอเก็บครั้งแรก…");
    } catch (e) {
      setError(`ติดต่อเซิร์ฟเวอร์ไม่ได้: ${(e as Error).message}`);
    }
  }, [range, host]);

  const pickHost = (h: string) => {
    localStorage.setItem("dgx-host", h);
    setSnap(null);
    setHist(null);
    setHost(h);
    if (window.innerWidth < 768) setSidebarOpen(false);
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- polling fetch
    void load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (window.innerWidth < 768) setSidebarOpen(false); // eslint-disable-line react-hooks/set-state-in-effect
  }, []);

  const s = snap?.system;
  const g = snap?.gpus[0];
  const isOnline = (ts: number) => now - ts < POLL_MS * 3;
  const online = !!snap && !error && isOnline(snap.ts);
  const memPct = s ? (100 * s.mem_used) / s.mem_total : 0;

  const gpuIdx = [...new Set(hist?.gpu.map((r) => r.gpu_index) ?? [])];
  const gpuRows = (i: number) => hist?.gpu.filter((r) => r.gpu_index === i) ?? [];
  const pts = (rows: Row[] | undefined, key: string, f: (v: number) => number = (v) => v) =>
    (rows ?? []).map((r) => ({ t: r.ts, v: r[key] == null ? null : f(r[key] as number) }));

  const navItem = "mx-2 flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-hover";

  return (
    <div className="flex h-full">
      {sidebarOpen && (
        <div className="fixed inset-0 z-20 bg-black/40 md:hidden" onClick={() => setSidebarOpen(false)} />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-[260px] flex-col bg-side transition-transform md:static md:z-auto ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full md:hidden"
        }`}
      >
        <div className="flex items-center justify-between p-2">
          <button title="ปิดแถบข้าง" className="rounded-lg p-2 text-muted hover:bg-hover" onClick={() => setSidebarOpen(false)}>
            <SidebarIcon className="size-5" />
          </button>
        </div>
        <div className="mx-2 mb-2 flex items-center gap-2 px-3 py-2 text-sm">
          <span className="flex size-6 items-center justify-center rounded-full bg-accent text-black">
            <SparkIcon className="size-4" />
          </span>
          <span className="font-medium">DGX Monitor</span>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto pb-4">
          <div className="px-5 pb-1 pt-3 text-xs font-medium text-muted">หน้า</div>
          <a href="#overview" className={navItem}><GaugeIcon className="size-4 text-muted" />ภาพรวม</a>
          <a href="#history" className={navItem}><ActivityIcon className="size-4 text-muted" />ประวัติย้อนหลัง</a>
          <a href="#processes" className={navItem}><ListIcon className="size-4 text-muted" />โปรเซสที่ใช้ GPU</a>
          <div className="px-5 pb-1 pt-5 text-xs font-medium text-muted">เครื่อง ({hosts.length})</div>
          {hosts.map((h) => (
            <button
              key={h.host}
              onClick={() => pickHost(h.host)}
              className={`${navItem} w-[calc(100%-1rem)] text-left ${h.host === host ? "bg-hover font-medium" : ""}`}
            >
              <span
                title={isOnline(h.last_seen) ? "ออนไลน์" : `ไม่ได้รับข้อมูลตั้งแต่ ${new Date(h.last_seen).toLocaleString("th-TH")}`}
                className={`size-2 shrink-0 rounded-full ${isOnline(h.last_seen) ? "bg-[var(--good)]" : "bg-danger"}`}
              />
              <span className="min-w-0 flex-1 truncate">
                {h.host}
                {h.local && <span className="ml-1 text-xs font-normal text-muted">(เซิร์ฟเวอร์)</span>}
              </span>
              <span className="shrink-0 text-xs font-normal tabular-nums text-muted">
                {isOnline(h.last_seen) ? `GPU ${fmt(h.gpu_util, 0)}%` : "ออฟไลน์"}
              </span>
            </button>
          ))}
        </nav>
        <div className="border-t border-line p-3 text-xs text-muted">
          <div className="flex items-center gap-2">
            <span className={`size-2 rounded-full ${snap === null && !error ? "animate-pulse bg-muted" : online ? "bg-accent" : "bg-danger"}`} />
            <span>{error ?? (online ? `ออนไลน์ · ${snap!.hostname}` : "ไม่ได้รับข้อมูลล่าสุด")}</span>
          </div>
          <div className="mt-1">{g?.name ?? "—"} · {snap?.cpus ?? "—"} คอร์</div>
          {hist && <div className="mt-1">SQLite {hist.stored.n.toLocaleString("th-TH")} แถว</div>}
        </div>
      </aside>

      <main className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-2 md:px-4">
          {!sidebarOpen && (
            <button title="เปิดแถบข้าง" className="rounded-lg p-2 text-muted hover:bg-hover" onClick={() => setSidebarOpen(true)}>
              <SidebarIcon className="size-5" />
            </button>
          )}
          <h2 className="truncate text-lg font-medium">ประสิทธิภาพระบบ{host && <span className="text-muted"> · {host}</span>}</h2>
          <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex">
            <span className={`size-2 rounded-full ${online ? "animate-pulse bg-accent" : "bg-danger"}`} />
            {snap ? `อัปเดต ${new Date(snap.ts).toLocaleTimeString("th-TH")}` : "กำลังโหลด…"}
          </span>
          <div className="flex-1" />
          <div className="flex rounded-lg border border-line p-0.5 text-sm">
            {(["chart", "table"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`rounded-md px-3 py-1 ${view === v ? "bg-hover font-medium" : "text-muted"}`}
              >
                {v === "chart" ? "กราฟ" : "ตาราง"}
              </button>
            ))}
          </div>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
            {/* ---------- KPI row ---------- */}
            <section id="overview" className="grid scroll-mt-6 grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile label="GPU ใช้งาน" value={fmt(g?.util, 0)} unit="%" meter={g?.util ?? undefined} sub={g?.sm_clock != null ? `ความถี่ ${g.sm_clock} MHz` : undefined} />
              <Tile label="กำลังไฟ GPU" value={fmt(g?.power, 1)} unit="W" sub={g?.power_limit != null ? `จำกัดที่ ${g.power_limit} W` : "GB10 ไม่รายงานค่าจำกัด"} />
              <Tile label="อุณหภูมิ GPU" value={fmt(g?.temp, 0)} unit="°C" status={tempStatus(g?.temp)} />
              <Tile label="CPU ใช้งาน" value={fmt(s?.cpu_util, 0)} unit="%" meter={s?.cpu_util ?? undefined} sub={s ? `load ${s.load1.toFixed(2)} / ${s.load5.toFixed(2)} / ${s.load15.toFixed(2)}` : undefined} />
            </section>

            {/* ---------- machine card ---------- */}
            {snap && s && (
              <section className="rounded-2xl border border-line p-4">
                <div className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full bg-accent" />
                  <span className="font-medium">{snap.hostname}</span>
                  <span className="flex-1" />
                  {online ? (
                    <span className="flex items-center gap-1 text-xs text-muted">
                      <span className="size-2 rounded-full bg-[var(--good)]" />ออนไลน์
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-xs text-danger">⚠ ไม่ได้รับข้อมูล</span>
                  )}
                </div>
                <div className="mt-1 text-xs text-muted">
                  {snap.gpus.map((x) => x.name).join(", ") || "ไม่พบ GPU"} · {snap.cpus} คอร์
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                  <Mini label="อุณหภูมิ CPU" value={`${fmt(s.cpu_temp, 0)}°C`} />
                  <Mini label="Load (1 นาที)" value={s.load1.toFixed(2)} />
                  <Mini label="รับเข้า" value={`${mbps(s.net_rx)} MB/s`} />
                  <Mini label="ส่งออก" value={`${mbps(s.net_tx)} MB/s`} />
                </div>
                <div className="grid gap-x-6 md:grid-cols-3">
                  <Bar label="หน่วยความจำ (ใช้ร่วม CPU+GPU)" pct={memPct} text={`${gib(s.mem_used)} / ${gib(s.mem_total)} GiB`} />
                  <Bar label="Swap" pct={s.swap_total ? (100 * s.swap_used) / s.swap_total : 0} text={`${gib(s.swap_used)} / ${gib(s.swap_total)} GiB`} />
                  <Bar label="ดิสก์ /" pct={(100 * s.disk_used) / s.disk_total} text={`${s.disk_used} / ${s.disk_total} GiB`} />
                </div>
              </section>
            )}
            {!snap && <p className="text-sm text-muted">{error ?? "กำลังโหลด…"}</p>}

            {/* ---------- history ---------- */}
            <section id="history" className="scroll-mt-6 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="font-medium">ประวัติย้อนหลัง</h3>
                <span className="text-xs text-muted">เก็บใน SQLite ทุก 5 วินาที</span>
                <span className="flex-1" />
                <div className="flex flex-wrap rounded-lg border border-line p-0.5 text-sm">
                  {RANGES.map(([r, label]) => (
                    <button
                      key={r}
                      onClick={() => setRange(r)}
                      className={`rounded-md px-2.5 py-1 ${range === r ? "bg-hover font-medium" : "text-muted"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {hist && view === "chart" && (
                <div className="grid gap-4 lg:grid-cols-2">
                  {gpuIdx.map((i) => (
                    <LineChart key={`u${i}`} title={gpuIdx.length > 1 ? `GPU ${i} ใช้งาน` : "GPU ใช้งาน"} unit="%" max={100} digits={0} from={hist.from} to={hist.to}
                      series={[{ name: "GPU", color: "var(--series-1)", points: pts(gpuRows(i), "util") }]} />
                  ))}
                  {gpuIdx.map((i) => (
                    <LineChart key={`p${i}`} title={gpuIdx.length > 1 ? `GPU ${i} กำลังไฟ` : "กำลังไฟ GPU"} unit="W" digits={1} from={hist.from} to={hist.to}
                      series={[{ name: "ไฟ", color: "var(--series-1)", points: pts(gpuRows(i), "power") }]} />
                  ))}
                  {gpuIdx.map((i) => (
                    <LineChart key={`t${i}`} title={gpuIdx.length > 1 ? `GPU ${i} อุณหภูมิ` : "อุณหภูมิ GPU"} unit="°C" digits={1} from={hist.from} to={hist.to}
                      series={[{ name: "อุณหภูมิ", color: "var(--series-1)", points: pts(gpuRows(i), "temp") }]} />
                  ))}
                  <LineChart title="CPU ใช้งาน" unit="%" max={100} digits={0} from={hist.from} to={hist.to}
                    series={[{ name: "CPU", color: "var(--series-1)", points: pts(hist.system, "cpu_util") }]} />
                  <LineChart title="หน่วยความจำที่ใช้" unit="GiB" digits={1} max={s ? Math.ceil(s.mem_total / 1024) : undefined} from={hist.from} to={hist.to}
                    series={[{ name: "RAM", color: "var(--series-1)", points: pts(hist.system, "mem_used", (v) => v / 1024) }]} />
                  <LineChart title="เครือข่าย" unit="MB/s" digits={2} from={hist.from} to={hist.to}
                    series={[
                      { name: "รับเข้า", color: "var(--series-1)", points: pts(hist.system, "net_rx", (v) => v / 1048576) },
                      { name: "ส่งออก", color: "var(--series-2)", points: pts(hist.system, "net_tx", (v) => v / 1048576) },
                    ]} />
                </div>
              )}
              {hist && view === "table" && <HistoryTable hist={hist} />}
            </section>

            {/* ---------- processes ---------- */}
            <section id="processes" className="scroll-mt-6 overflow-x-auto rounded-2xl border border-line">
              <div className="flex items-baseline gap-3 px-4 pb-2 pt-4">
                <h3 className="font-medium">โปรเซสที่ใช้ GPU</h3>
                <span className="text-xs text-muted">{snap?.processes.length ?? 0} โปรเซส</span>
              </div>
              {snap?.processes.length ? (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-line bg-hover/50">
                      <th className="px-4 py-2 text-left font-medium">PID</th>
                      <th className="px-4 py-2 text-left font-medium">ชื่อ</th>
                      <th className="px-4 py-2 text-right font-medium">หน่วยความจำ GPU</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snap.processes.map((p) => (
                      <tr key={p.pid} className="border-b border-line last:border-0">
                        <td className="px-4 py-2 tabular-nums text-muted">{p.pid}</td>
                        <td className="px-4 py-2 font-mono text-[13px]">{p.name}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{gib(p.used_memory)} GiB</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="px-4 pb-4 text-sm text-muted">ไม่มีโปรเซสที่ใช้ GPU</p>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Tile({ label, value, unit, sub, meter, status }: {
  label: string; value: string; unit: string; sub?: string; meter?: number; status?: Status;
}) {
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-2 text-sm text-muted">
        <span>{label}</span>
        {status && (
          <span className="flex items-center gap-1 text-xs">
            <span aria-hidden style={{ color: `var(--${status})` }}>{STATUS[status].icon}</span>
            {STATUS[status].label}
          </span>
        )}
      </div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-3xl font-semibold tabular-nums">{value}</span>
        <span className="text-sm text-muted">{unit}</span>
      </div>
      {meter != null && <Meter pct={meter} />}
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

function Meter({ pct }: { pct: number }) {
  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--track)]">
      <div
        className="h-full rounded-full bg-[var(--meter)] transition-[width] duration-500"
        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
      />
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-hover/60 px-1 py-2">
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  );
}

function Bar({ label, pct, text }: { label: string; pct: number; text: string }) {
  return (
    <div className="mt-3 text-xs">
      <div className="flex justify-between gap-2">
        <span className="text-muted">{label}</span>
        <span className="tabular-nums">{text} ({pct.toFixed(0)}%)</span>
      </div>
      <Meter pct={pct} />
    </div>
  );
}

function HistoryTable({ hist }: { hist: History }) {
  const gpuAt = new Map(hist.gpu.filter((r) => r.gpu_index === hist.gpu[0]?.gpu_index).map((r) => [r.ts, r]));
  const rows = [...hist.system].reverse();
  const cols: [string, (r: Row, gr?: Row) => string][] = [
    ["GPU (%)", (_, gr) => fmt(gr?.util, 0)],
    ["ไฟ GPU (W)", (_, gr) => fmt(gr?.power, 1)],
    ["อุณหภูมิ GPU (°C)", (_, gr) => fmt(gr?.temp, 1)],
    ["CPU (%)", (r) => fmt(r.cpu_util, 1)],
    ["อุณหภูมิ CPU (°C)", (r) => fmt(r.cpu_temp, 1)],
    ["หน่วยความจำ (GiB)", (r) => gib(r.mem_used)],
    ["รับเข้า (MB/s)", (r) => mbps(r.net_rx)],
    ["ส่งออก (MB/s)", (r) => mbps(r.net_tx)],
  ];
  return (
    <div className="max-h-[520px] overflow-auto rounded-2xl border border-line">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-main">
          <tr className="border-b border-line bg-hover/50">
            <th className="px-4 py-2 text-left font-medium">เวลา</th>
            {cols.map(([h]) => <th key={h} className="whitespace-nowrap px-4 py-2 text-right font-medium">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.ts} className="border-b border-line last:border-0">
              <td className="whitespace-nowrap px-4 py-2 text-muted">{new Date(r.ts).toLocaleString("th-TH")}</td>
              {cols.map(([h, f]) => <td key={h} className="px-4 py-2 text-right tabular-nums">{f(r, gpuAt.get(r.ts))}</td>)}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={cols.length + 1} className="px-4 py-6 text-center text-muted">ยังไม่มีข้อมูลในช่วงนี้</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
