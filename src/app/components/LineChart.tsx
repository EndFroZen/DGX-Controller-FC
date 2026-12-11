"use client";

import { useEffect, useRef, useState } from "react";

export type Series = {
  name: string;
  color: string;
  points: { t: number; v: number | null }[];
};

type Props = {
  title: string;
  unit: string;
  series: Series[];
  from: number;
  to: number;
  max?: number; // fixed top (e.g. 100 for %); otherwise auto
  digits?: number;
};

const H = 170, padL = 40, padR = 12, padT = 10, padB = 22;

function niceMax(v: number) {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}
const fmtAxis = (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(2)}`);

function timeLabel(t: number, span: number) {
  const d = new Date(t);
  return span > 2 * 86_400_000
    ? d.toLocaleDateString("th-TH", { day: "numeric", month: "short" })
    : d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
}

export default function LineChart({ title, unit, series, from, to, max, digits = 1 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(500);
  const [hoverT, setHoverT] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const all = series.flatMap((s) => s.points.flatMap((p) => (p.v == null ? [] : [p.v])));
  const yMax = max ?? niceMax(Math.max(1, ...all) * 1.05);
  const X = (t: number) => padL + ((t - from) / (to - from)) * (w - padL - padR);
  const Y = (v: number) => padT + (1 - Math.min(v, yMax) / yMax) * (H - padT - padB);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax);
  const ticksX = [0, 1, 2, 3, 4].map((i) => from + ((to - from) * i) / 4);
  const multi = series.length > 1;
  // break the line where samples are missing (server was down, etc.)
  const gap = Math.max(30_000, ((to - from) / 300) * 3);

  const path = (pts: Series["points"]) => {
    let d = "";
    let prev = -Infinity;
    let pen = false;
    for (const { t, v } of pts) {
      if (v == null || t - prev > gap) pen = false;
      if (v != null) {
        d += `${pen ? "L" : "M"}${X(t).toFixed(1)},${Y(v).toFixed(1)}`;
        pen = true;
      }
      prev = t;
    }
    return d;
  };

  const nearest = (pts: Series["points"], t: number) => {
    let best: Series["points"][number] | null = null;
    for (const p of pts) if (p.v != null && (!best || Math.abs(p.t - t) < Math.abs(best.t - t))) best = p;
    return best && Math.abs(best.t - t) < gap ? best : null;
  };
  const hoverVals = hoverT == null ? [] : series.map((s) => ({ s, p: nearest(s.points, hoverT) }));
  const hoverAt = hoverVals.find((h) => h.p)?.p?.t;

  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-medium">{title}</h3>
        <span className="text-xs text-muted">{unit}</span>
        <span className="flex-1" />
        {multi &&
          series.map((s) => (
            <span key={s.name} className="flex items-center gap-1.5 text-xs text-muted">
              <span className="h-0.5 w-3 rounded-full" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
      </div>
      <div
        ref={ref}
        className="relative"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const t = from + ((e.clientX - r.left - padL) / (w - padL - padR)) * (to - from);
          setHoverT(t >= from && t <= to ? t : null);
        }}
        onPointerLeave={() => setHoverT(null)}
      >
        <svg width={w} height={H} className="block" role="img" aria-label={`กราฟ${title}`}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={padL} x2={w - padR} y1={Y(v)} y2={Y(v)} stroke="var(--grid)" strokeWidth={1} />
              <text x={padL - 6} y={Y(v)} dy="0.32em" textAnchor="end" className="fill-[var(--muted)] text-[10px] tabular-nums">
                {fmtAxis(v)}
              </text>
            </g>
          ))}
          {ticksX.map((t, i) => (
            <text
              key={i}
              x={X(t)}
              y={H - 6}
              textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
              className="fill-[var(--muted)] text-[10px]"
            >
              {i === 4 ? "ตอนนี้" : timeLabel(t, to - from)}
            </text>
          ))}
          {series.map((s) => (
            <path
              key={s.name}
              d={path(s.points)}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {hoverAt != null && (
            <>
              <line x1={X(hoverAt)} x2={X(hoverAt)} y1={padT} y2={H - padB} stroke="var(--muted)" strokeWidth={1} strokeDasharray="3 3" />
              {hoverVals.map(
                ({ s, p }) =>
                  p?.v != null && (
                    <circle key={s.name} cx={X(p.t)} cy={Y(p.v)} r={4} fill={s.color} stroke="var(--main)" strokeWidth={2} />
                  ),
              )}
            </>
          )}
        </svg>
        {hoverAt != null && (
          <div
            className="pointer-events-none absolute top-1 z-10 rounded-lg border border-line bg-main px-2.5 py-1.5 text-xs shadow-lg dark:bg-bubble"
            style={X(hoverAt) > w / 2 ? { right: w - X(hoverAt) + 10 } : { left: X(hoverAt) + 10 }}
          >
            <div className="mb-0.5 text-muted">{new Date(hoverAt).toLocaleString("th-TH")}</div>
            {hoverVals.map(({ s, p }) => (
              <div key={s.name} className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="size-2 rounded-full" style={{ background: s.color }} />
                {multi && <span className="text-muted">{s.name}</span>}
                <span className="font-medium tabular-nums">
                  {p?.v == null ? "—" : p.v.toFixed(digits)} {unit}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="mt-1 flex gap-4 text-xs text-muted">
        {series.map((s) => {
          const v = [...s.points].reverse().find((p) => p.v != null)?.v;
          return (
            <span key={s.name} className="flex items-center gap-1.5">
              {multi && <span className="size-2 rounded-full" style={{ background: s.color }} />}
              {multi ? s.name : "ล่าสุด"}:{" "}
              <span className="font-medium text-ink tabular-nums">
                {v == null ? "—" : v.toFixed(digits)} {unit}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
