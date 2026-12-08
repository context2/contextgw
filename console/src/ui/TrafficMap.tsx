// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Who called, through the gateway, into which spaces. Hover a row to run the gradient along its line; click to open it.
import { type ReactNode, useId, useState } from 'react';
import { Beam } from './Beam';
import { Logo } from './Logo';
import { Orb } from './Orb';

export interface Party { id: string; label: string; count: number }
const ROW = 58;
const WIDTH = 200;

function Lines({ items, rows, hot, flip }: { items: Party[]; rows: number; hot: string | null; flip?: boolean }) {
  const beam = useId();
  const height = rows * ROW;
  const offset = ((rows - items.length) * ROW) / 2;
  const peak = Math.max(1, ...items.map((p) => p.count));
  return (
    <svg className="flow-lines" viewBox={`0 0 ${WIDTH} ${height}`} height={height} preserveAspectRatio="none" aria-hidden="true">
      <defs><Beam id={beam} x={WIDTH} /></defs>
      {items.map((p, i) => {
        const y = offset + i * ROW + ROW / 2;
        const [from, to] = flip ? [height / 2, y] : [y, height / 2];
        const d = `M0 ${from} C ${WIDTH / 2} ${from}, ${WIDTH / 2} ${to}, ${WIDTH} ${to}`;
        return (
          <g key={p.id} data-hot={hot === p.id || undefined} data-quiet={p.count === 0 || undefined}>
            <path d={d} className="flow-line" style={{ strokeWidth: 1 + p.count / peak, stroke: hot === p.id ? `url(#${beam})` : undefined }} />
          </g>
        );
      })}
    </svg>
  );
}

export function TrafficMap({ agents, spaces, center, onAgent, onSpace }: {
  agents: Party[]; spaces: Party[]; center: ReactNode; onAgent: (id: string) => void; onSpace: (id: string) => void;
}) {
  const [hot, setHot] = useState<string | null>(null);
  const rows = Math.max(3, agents.length, spaces.length);
  const column = (title: string, items: Party[], key: string, open: (id: string) => void, avatar: boolean) => (
    <div className="traffic-side">
      <span className="traffic-title">{title}</span>
      <div style={{ height: rows * ROW }}>
        {items.length === 0 && <span className="traffic-none">None yet</span>}
        {items.map((p) => (
          <button key={p.id} type="button" className="flow-layer traffic-node" onClick={() => open(p.id)}
            onMouseEnter={() => setHot(key + p.id)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(key + p.id)} onBlur={() => setHot(null)}>
            {avatar ? <Orb name={p.id} size={26} /> : <i aria-hidden="true">{p.label.charAt(0).toUpperCase()}</i>}
            <b>{p.label}</b>
            <span>{p.count.toLocaleString()}</span>
          </button>
        ))}
      </div>
    </div>
  );
  const keyed = (items: Party[], key: string) => items.map((p) => ({ ...p, id: key + p.id }));
  return (
    <section className="traffic" aria-label="Traffic through the gateway">
      {column('Agents', agents, 'a:', onAgent, true)}
      <Lines items={keyed(agents, 'a:')} rows={rows} hot={hot} />
      <div className="traffic-hub"><Logo size={30} wordmark={false} />{center}</div>
      <Lines items={keyed(spaces, 's:')} rows={rows} hot={hot} flip />
      {column('Spaces', spaces, 's:', onSpace, false)}
    </section>
  );
}
