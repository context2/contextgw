// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// One request fanning out to the guardrail layers; the line to the open layer carries the colour.
import { useId } from 'react';
import { Beam } from './Beam';
import { PluginIcon } from './PluginIcon';

export interface FlowLayer { id: string; title: string; detail: string; icon: string }

const ROW = 76;
const WIDTH = 320;

export function LayerFlow({ layers, active, onSelect }: { layers: FlowLayer[]; active: string; onSelect: (id: string) => void }) {
  const beam = useId();
  const height = layers.length * ROW;
  const curve = (i: number) => `M0 ${height / 2} C ${WIDTH * 0.55} ${height / 2}, ${WIDTH * 0.5} ${i * ROW + ROW / 2}, ${WIDTH} ${i * ROW + ROW / 2}`;
  const open = layers.findIndex((l) => l.id === active);
  return (
    <div className="flow">
      <div className="flow-source"><b>Request</b><span>Passes every layer in order</span></div>
      <svg className="flow-lines" viewBox={`0 0 ${WIDTH} ${height}`} height={height} preserveAspectRatio="none" aria-hidden="true">
        <defs><Beam id={beam} x={WIDTH} /></defs>
        {layers.map((l, i) => <path key={l.id} d={curve(i)} className="flow-line" />)}
        {open >= 0 && <path d={curve(open)} className="flow-line" style={{ stroke: `url(#${beam})` }} />}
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
