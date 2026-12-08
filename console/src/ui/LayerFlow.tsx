// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// One request fanning out to the guardrail layers; the line to the open layer carries the colour.
import { PluginIcon } from './PluginIcon';

export interface FlowLayer { id: string; title: string; detail: string; icon: string }

const ROW = 76;
const WIDTH = 320;

export function LayerFlow({ layers, active, onSelect }: { layers: FlowLayer[]; active: string; onSelect: (id: string) => void }) {
  const height = layers.length * ROW;
  const curve = (i: number) => `M0 ${height / 2} C ${WIDTH * 0.55} ${height / 2}, ${WIDTH * 0.5} ${i * ROW + ROW / 2}, ${WIDTH} ${i * ROW + ROW / 2}`;
  const open = layers.findIndex((l) => l.id === active);
  return (
    <div className="flow">
      <div className="flow-source"><b>Request</b><span>Passes every layer in order</span></div>
      <svg className="flow-lines" viewBox={`0 0 ${WIDTH} ${height}`} height={height} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="flow-beam" gradientUnits="userSpaceOnUse" x1="0" x2={WIDTH} y1="0" y2="0">
            <stop offset="0.1" stopColor="var(--panel-line)" />
            <stop offset="0.28" stopColor="#1735f4" />
            <stop offset="0.46" stopColor="#22c3e6" />
            <stop offset="0.62" stopColor="#f59e0b" />
            <stop offset="0.78" stopColor="#ef4423" />
            <stop offset="1" stopColor="#00fabe" />
          </linearGradient>
        </defs>
        {layers.map((l, i) => <path key={l.id} d={curve(i)} className="flow-line" />)}
        {open >= 0 && <path d={curve(open)} className="flow-line" style={{ stroke: 'url(#flow-beam)' }} />}
      </svg>
      <div className="flow-layers" role="tablist" aria-label="Guardrail layers">
        {layers.map((l) => (
          <button key={l.id} type="button" role="tab" aria-selected={l.id === active} className="flow-layer" onClick={() => onSelect(l.id)}>
            <PluginIcon name={l.icon} size={42} />
            <span><b>{l.title}</b><span>{l.detail}</span></span>
          </button>
        ))}
      </div>
    </div>
  );
}
