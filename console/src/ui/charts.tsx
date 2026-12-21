// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type RefObject, useEffect, useId, useRef, useState } from 'react';

interface Series { name: string; color: string }
interface Bucket { label: string; values: number[]; tick?: string }  // tick: the short axis label, empty for none

const fill = (color: string) => `rgb(var(${color}))`;
const count = (n: number) => n.toLocaleString();

function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const watch = new ResizeObserver(() => setWidth(box.clientWidth));
    watch.observe(box);
    setWidth(box.clientWidth);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
}

function niceStep(max: number) {  // a whole-number step giving about four gridlines
  const raw = Math.max(max / 4, 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power;
}

function Legend({ series }: { series: Series[] }) {
  return (
    <div className="legend">
      {series.map((s) => <span key={s.name}><i className="swatch" style={{ background: fill(s.color) }} />{s.name}</span>)}
    </div>
  );
}

export function StackedBars({ title, buckets, series, height = 240, unit = 'Requests' }: {
  title: string; buckets: Bucket[]; series: Series[]; height?: number; unit?: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  const left = 56;
  const bottom = 24;
  const plot = Math.max(width - left - 8, 0);
  const totals = buckets.map((b) => b.values.reduce((a, v) => a + v, 0));
  const peak = Math.max(0, ...totals);
  const gap = niceStep(peak);
  const top = Math.max(1, Math.ceil(peak / gap)) * gap;
  const grid = Array.from({ length: top / gap + 1 }, (_, i) => i * gap);
  const step = buckets.length ? plot / buckets.length : 0;
  const y = (v: number) => 8 + (height - bottom - 8) * (1 - v / top);
  const ticks: { i: number; text: string; x: number }[] = [];
  let last = -Infinity;
  buckets.forEach((b, i) => {  // labels never overlap: each waits until the previous one's width has passed
    const text = b.tick ?? b.label;
    const x = left + i * step + step / 2;
    const half = text.length * 3.3 + 6;
    if (!text || x - half < last || x + half > width) return;
    ticks.push({ i, text, x });
    last = x + half;
  });
  const at = hover === null ? null : buckets[hover];
  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-labelledby={id}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const x = e.clientX - e.currentTarget.getBoundingClientRect().left - left;
            setHover(x >= 0 && x < plot ? Math.min(Math.floor(x / step), buckets.length - 1) : null);
          }}>
          <title id={id}>{title}</title>
          {grid.map((tick) => (
            <g key={tick}>
              <line className="grid" x1={left} x2={width - 8} y1={y(tick)} y2={y(tick)} />
              <text className="axis" x={left - 8} y={y(tick) + 4} textAnchor="end">{count(tick)}</text>
            </g>
          ))}
          <text className="axis" textAnchor="middle" transform={`translate(12 ${y(top / 2)}) rotate(-90)`}>{unit}</text>
          {hover !== null && <rect className="band" x={left + hover * step} y={y(top)} width={step} height={y(0) - y(top)} />}
          {ticks.map((t) => <text key={t.i} className="axis" x={t.x} y={height - 6} textAnchor="middle">{t.text}</text>)}
          {buckets.map((b, i) => {
            let base = 0;
            return (
              <g key={i}>
                {b.values.map((v, s) => {
                  if (!v) return null;
                  const rect = <rect key={s} x={left + i * step + step * 0.2} width={step * 0.6} y={y(base + v)}
                    height={y(base) - y(base + v)} style={{ fill: fill(series[s].color) }} />;
                  base += v;
                  return rect;
                })}
              </g>
            );
          })}
        </svg>
      )}
      {at && hover !== null && (
        <div className="tip" style={{ top: 8, left: Math.min(Math.max(left + hover * step + step / 2 - 70, 0), Math.max(width - 160, 0)) }}>
          <b>{at.label}</b>
          {series.map((s, i) => (
            <div className="tip-row" key={s.name}>
              <i className="swatch" style={{ background: fill(s.color) }} />{s.name}<b>{count(at.values[i])}</b>
            </div>
          ))}
          <div className="tip-row tip-total">Total<b>{count(totals[hover])}</b></div>
        </div>
      )}
      <Legend series={series} />
      <table className="sr-only">
        <caption>{title}</caption>
        <thead><tr><th>Period</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
        <tbody>
          {buckets.map((b, i) => <tr key={i}><th>{b.label}</th>{b.values.map((v, s) => <td key={s}>{v}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
