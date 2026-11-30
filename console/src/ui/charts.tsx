// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';

export interface Series { name: string; color: string }
export interface Bucket { label: string; values: number[] }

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

function niceMax(n: number) {
  if (n <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(n));
  const lead = n / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power;
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <div className="cx-legend">
      {series.map((s) => <span key={s.name}><i className="cx-swatch" style={{ background: fill(s.color) }} />{s.name}</span>)}
    </div>
  );
}

export function StackedBars({ title, buckets, series, height = 240 }: {
  title: string; buckets: Bucket[]; series: Series[]; height?: number;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  const left = 40;
  const bottom = 24;
  const plot = Math.max(width - left - 8, 0);
  const totals = buckets.map((b) => b.values.reduce((a, v) => a + v, 0));
  const top = niceMax(Math.max(0, ...totals));
  const step = buckets.length ? plot / buckets.length : 0;
  const y = (v: number) => 8 + (height - bottom - 8) * (1 - v / top);
  const every = Math.ceil(buckets.length / Math.max(Math.floor(plot / 64), 1));
  const at = hover === null ? null : buckets[hover];
  return (
    <div className="cx-chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-labelledby={id}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const x = e.clientX - e.currentTarget.getBoundingClientRect().left - left;
            setHover(x >= 0 && x < plot ? Math.min(Math.floor(x / step), buckets.length - 1) : null);
          }}>
          <title id={id}>{title}</title>
          {[0, top / 2, top].map((tick) => (
            <g key={tick}>
              <line className="cx-grid" x1={left} x2={width - 8} y1={y(tick)} y2={y(tick)} />
              <text className="cx-axis" x={left - 8} y={y(tick) + 4} textAnchor="end">{count(tick)}</text>
            </g>
          ))}
          {buckets.map((b, i) => {
            let base = 0;
            return (
              <g key={i} opacity={hover === null || hover === i ? 1 : 0.55}>
                {b.values.map((v, s) => {
                  if (!v) return null;
                  const rect = <rect key={s} x={left + i * step + step * 0.15} width={step * 0.7} y={y(base + v)}
                    height={y(base) - y(base + v)} rx={2} style={{ fill: fill(series[s].color) }} />;
                  base += v;
                  return rect;
                })}
                {i % every === 0 && (
                  <text className="cx-axis" x={left + i * step + step / 2} y={height - 6} textAnchor="middle">{b.label}</text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {at && hover !== null && (
        <div className="cx-tip" style={{ top: 8, left: Math.min(Math.max(left + hover * step + step / 2 - 70, 0), Math.max(width - 160, 0)) }}>
          <b>{at.label}</b>
          {series.map((s, i) => (
            <div className="cx-tip-row" key={s.name}>
              <i className="cx-swatch" style={{ background: fill(s.color) }} />{s.name}<b>{count(at.values[i])}</b>
            </div>
          ))}
        </div>
      )}
      <table className="cx-sr">
        <caption>{title}</caption>
        <thead><tr><th>Period</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
        <tbody>
          {buckets.map((b, i) => <tr key={i}><th>{b.label}</th>{b.values.map((v, s) => <td key={s}>{v}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export function Sparkline({ title, values, color }: { title: string; values: number[]; color: string }) {
  const id = useId();
  const top = Math.max(1, ...values);
  const point = (v: number, i: number) => `${values.length > 1 ? (i / (values.length - 1)) * 100 : 50},${34 - (v / top) * 30}`;
  const line = values.map(point).join(' ');
  return (
    <svg className="cx-spark" viewBox="0 0 100 36" preserveAspectRatio="none" role="img" aria-labelledby={id}>
      <title id={id}>{title}</title>
      <polygon points={`0,36 ${line} 100,36`} style={{ fill: fill(color), opacity: 0.12 }} />
      <polyline points={line} fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round"
        style={{ stroke: fill(color) }} />
    </svg>
  );
}

export function Donut({ title, slices, center }: {
  title: string; slices: { name: string; value: number; color: string }[]; center: ReactNode;
}) {
  const id = useId();
  const total = slices.reduce((a, s) => a + s.value, 0);
  const radius = 50;
  const length = 2 * Math.PI * radius;
  let used = 0;
  return (
    <div className="cx-split">
      <svg width={150} height={150} viewBox="0 0 150 150" role="img" aria-labelledby={id}>
        <title id={id}>{title}</title>
        <circle cx={75} cy={75} r={radius} fill="none" strokeWidth={18} style={{ stroke: 'var(--color-fill-2)' }} />
        {total > 0 && slices.map((s) => {
          const part = (s.value / total) * length;
          const circle = (
            <circle key={s.name} cx={75} cy={75} r={radius} fill="none" strokeWidth={18} transform="rotate(-90 75 75)"
              strokeDasharray={`${part} ${length - part}`} strokeDashoffset={-used} style={{ stroke: fill(s.color) }}>
              <title>{`${s.name}: ${count(s.value)} (${Math.round((s.value / total) * 100)}%)`}</title>
            </circle>
          );
          used += part;
          return circle;
        })}
        <foreignObject x={35} y={55} width={80} height={40}>
          <div style={{ textAlign: 'center', lineHeight: 1.2 }}>{center}</div>
        </foreignObject>
      </svg>
      <ul className="cx-bars" style={{ flex: 1, minWidth: 140 }}>
        {slices.map((s) => (
          <li key={s.name} className="cx-bar-head" style={{ margin: 0 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <i className="cx-swatch" style={{ background: fill(s.color) }} />{s.name}
            </span>
            <span>{count(s.value)}{total > 0 && <span className="cx-muted"> {Math.round((s.value / total) * 100)}%</span>}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BarList({ items, color, empty, onOpen }: {
  items: { name: string; value: number }[]; color: string; empty: string; onOpen?: (name: string) => void;
}) {
  const top = Math.max(1, ...items.map((i) => i.value));
  if (items.length === 0) return <span className="cx-muted">{empty}</span>;
  return (
    <ul className="cx-bars">
      {items.map((item) => (
        <li key={item.name}>
          <div className="cx-bar-head">
            {onOpen ? <a href={`#/spaces/${encodeURIComponent(item.name)}`} onClick={(e) => { e.preventDefault(); onOpen(item.name); }}>{item.name}</a>
              : <span>{item.name}</span>}
            <span>{count(item.value)}</span>
          </div>
          <div className="cx-bar-track" role="presentation"><div style={{ width: `${(item.value / top) * 100}%`, background: fill(color) }} /></div>
        </li>
      ))}
    </ul>
  );
}
