// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A force-directed graph: drag nodes, drag the ground to pan, scroll or use the buttons to zoom, hover to trace neighbours.
import { ButtonBase, Tooltip } from './kit';
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force';
import { type PointerEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Fit, Minus, Plus, Search } from '../icons';
import { Beam } from './Beam';

type NodeKind = 'space' | 'document' | 'section' | 'entity';
export interface GraphNode { id: string; kind: NodeKind; label: string }
export interface GraphEdge { from: string; to: string; kind: 'contains' | 'link' | 'mention' }

const RADIUS: Record<NodeKind, number> = { space: 18, document: 10, section: 4, entity: 8 };
const LENGTH: Record<GraphEdge['kind'], number> = { contains: 80, link: 130, mention: 90 };
type Point = { x: number; y: number };
type View = Point & { k: number };

function layout(nodes: GraphNode[], edges: GraphEdge[]): Map<string, Point> {
  const items = nodes.map((n) => ({ ...n } as GraphNode & Partial<Point>));
  const links = edges.map((e) => ({ source: e.from, target: e.to, kind: e.kind, section: e.to.startsWith('section:') }));
  forceSimulation(items)
    .force('link', forceLink<(typeof items)[number], (typeof links)[number]>(links).id((n) => n.id)
      .distance((l) => (l.section ? 34 : LENGTH[l.kind])))
    .force('charge', forceManyBody().strength(-260))
    .force('collide', forceCollide<(typeof items)[number]>((n) => RADIUS[n.kind] + 12))
    .force('x', forceX().strength(0.04))
    .force('y', forceY().strength(0.07))
    .stop()
    .tick(300);
  return new Map(items.map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]));
}

export function NetworkGraph({ nodes, edges, matched, selected, onSelect }: {
  nodes: GraphNode[]; edges: GraphEdge[]; matched: Set<string> | null; selected: string | null; onSelect: (node: GraphNode) => void;
}) {
  // A refresh that changes nothing keeps the layout, and any node you moved
  const shape = JSON.stringify([nodes.map((n) => n.id), edges.map((e) => [e.from, e.to])]);
  // `shape` stands for nodes and edges: a refresh that changes neither must not rerun the layout
  // oxlint-disable-next-line react/exhaustive-deps
  const initial = useMemo(() => layout(nodes, edges), [shape]);
  const [moved, setMoved] = useState(new Map<string, Point>());
  const at = (id: string) => moved.get(id) ?? initial.get(id) ?? { x: 0, y: 0 };
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<string | null>(null);
  const box = useRef<SVGSVGElement>(null);
  const beam = useId();
  const drag = useRef<{ id: string | null; last: Point; far: boolean } | null>(null);

  const touched = useRef(false);
  const fit = () => {
    const el = box.current;
    const points = [...initial.values()];
    if (!el || !points.length) return;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.min(1.6, el.clientWidth / (right - left + 160), el.clientHeight / (bottom - top + 110));
    setView({ k, x: el.clientWidth / 2 - ((left + right) / 2) * k, y: el.clientHeight / 2 - ((top + bottom) / 2) * k });
    setMoved(new Map());
  };
  useEffect(() => {
    fit();
    const el = box.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => { if (!touched.current) fit(); });
    watch.observe(el);
    return () => watch.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fit reads the latest layout through `initial`
  }, [initial]);

  const zoom = (factor: number, cx?: number, cy?: number) => { touched.current = true; setView((v) => {
    const x = cx ?? (box.current?.clientWidth ?? 0) / 2;
    const y = cy ?? (box.current?.clientHeight ?? 0) / 2;
    const k = Math.min(4, Math.max(0.15, v.k * factor));
    return { k, x: x - ((x - v.x) / v.k) * k, y: y - ((y - v.y) / v.k) * k };
  }); };
  useEffect(() => {  // React's wheel handler is passive, so the page would scroll along
    const el = box.current;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el!.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el?.addEventListener('wheel', wheel, { passive: false });
    return () => el?.removeEventListener('wheel', wheel);
  }, []);

  const start = (id: string | null) => (e: PointerEvent) => {
    e.stopPropagation();
    box.current?.setPointerCapture(e.pointerId);
    drag.current = { id, last: { x: e.clientX, y: e.clientY }, far: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.last.x;
    const dy = e.clientY - d.last.y;
    if (!d.far && Math.hypot(dx, dy) < 3) return;
    d.far = true;
    d.last = { x: e.clientX, y: e.clientY };
    if (d.id) {
      const id = d.id;
      setMoved((m) => {
        const p = m.get(id) ?? initial.get(id)!;
        return new Map(m).set(id, { x: p.x + dx / view.k, y: p.y + dy / view.k });
      });
    } else setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    const node = d && !d.far && nodes.find((n) => n.id === d.id);
    if (node) onSelect(node);
  };

  const near = useMemo(() => {
    const id = hover ?? selected;
    if (!id) return null;
    return new Set([id, ...edges.filter((e) => e.from === id).map((e) => e.to), ...edges.filter((e) => e.to === id).map((e) => e.from)]);
  }, [hover, selected, edges]);
  const lit = near ?? matched;

  return (
    <div className="net">
      <svg ref={box} role="group" aria-label="Knowledge graph" onPointerDown={(e) => { touched.current = true; start(null)(e); }} onPointerMove={move} onPointerUp={end}>
        <defs>
          <Beam id={beam} x={160} y={160} seconds={4} />
          <marker id="net-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0 0L8 4L0 8z" fill="#00fabe" />
          </marker>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {edges.map((e) => {
            const a = at(e.from);
            const b = at(e.to);
            const off = lit && !(lit.has(e.from) && lit.has(e.to));
            const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const stop = e.kind === 'link' ? (length - RADIUS.document - 3) / length : 1;  // leave room for the arrowhead
            return (
              <line key={`${e.kind}:${e.from}>${e.to}`} className="net-edge" data-kind={e.kind} data-off={off || undefined} stroke={`url(#${beam})`}
                x1={a.x} y1={a.y} x2={a.x + (b.x - a.x) * stop} y2={a.y + (b.y - a.y) * stop}
                markerEnd={e.kind === 'link' ? 'url(#net-arrow)' : undefined} />
            );
          })}
          {nodes.map((n) => {
            const p = at(n.id);
            const named = n.kind !== 'section' || near?.has(n.id) || view.k > 1.8;
            return (
              <g key={n.id} className="net-node" data-kind={n.kind} data-off={(lit && !lit.has(n.id)) || undefined}
                data-selected={n.id === selected || undefined} transform={`translate(${p.x} ${p.y})`} tabIndex={0} role="button"
                aria-label={`${n.kind} ${n.label}`} onPointerDown={start(n.id)} onPointerEnter={() => setHover(n.id)}
                onPointerLeave={() => setHover(null)} onFocus={() => setHover(n.id)} onBlur={() => setHover(null)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(n); } }}>
                <circle r={RADIUS[n.kind]} />
                {named && <text y={RADIUS[n.kind] + 13} textAnchor="middle">{n.label.length > 28 ? `${n.label.slice(0, 27)}…` : n.label}</text>}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="net-tools" role="group" aria-label="Zoom">
        <Tooltip label="Zoom in" position="left"><ButtonBase disableRipple aria-label="Zoom in" onClick={() => zoom(1.3)}><Plus size={16} /></ButtonBase></Tooltip>
        <Tooltip label="Zoom out" position="left"><ButtonBase disableRipple aria-label="Zoom out" onClick={() => zoom(1 / 1.3)}><Minus size={16} /></ButtonBase></Tooltip>
        <Tooltip label="Fit to view" position="left"><ButtonBase disableRipple aria-label="Fit to view" onClick={fit}><Fit size={16} /></ButtonBase></Tooltip>
      </div>
      {matched && matched.size === 0 && <div className="net-note"><Search size={14} /> No matches</div>}
    </div>
  );
}
