// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// An empty page's picture: its own object in the middle, and what can fill it on dotted orbits, in the sidebar's hand and gradient.
import { type ReactNode, useId } from 'react';

const dot = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="1.1" fill="currentColor" stroke="none" />;

const ICONS: Record<string, ReactNode> = {
  spaces: <><path d="M12 6.5C10.3 5 7.8 4.5 4 4.5v13c3.8 0 6.3.5 8 2 1.7-1.5 4.2-2 8-2v-13c-3.8 0-6.3.5-8 2z" /><path d="M12 6.5v13" /></>,
  tables: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M3.5 10h17M3.5 14.8h17M10 10v9.5" /></>,
  graph: <><circle cx="6" cy="17.5" r="2.5" /><circle cx="18" cy="17.5" r="2.5" /><circle cx="12" cy="5.8" r="2.5" /><path d="m10.8 8-3.6 7.2M13.2 8l3.6 7.2M8.5 17.5h7" /></>,
  plug: <path d="M9 3.5v4M15 3.5v4M6.5 7.5h11v3.8a5.5 5.5 0 0 1-11 0zM12 16.8v3.7" />,
  agents: <><rect x="4" y="8" width="16" height="12" rx="4" /><path d="M12 8V5M2 13v2M22 13v2M9.5 16.5h5" /><circle cx="12" cy="3.8" r="1.2" />{dot(9, 12.8)}{dot(15, 12.8)}</>,
  search: <><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.5 15.5 4.5 4.5M8 9.2a3.4 3.4 0 0 1 2.6-1.7" /></>,
  shield: <><path d="M12 3.5 19 6v5.5c0 4.6-2.8 7.6-7 9-4.2-1.4-7-4.4-7-9V6z" /><path d="m8.8 11.8 2.3 2.3 4.3-4.4" /></>,
  key: <><circle cx="8" cy="15.5" r="4.5" /><path d="m11.3 12.3 8.2-8.2M16 7.6l2.8 2.8M13.6 10l2 2" /></>,
  doc: <><path d="M6 3.5h8.5L19 8v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1-1.5z" /><path d="M14 3.8V8.5h4.6M8.5 12.5h7M8.5 16h5" /></>,
  file: <><path d="M6 3.5h8.5L19 8v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1-1.5z" /><path d="M14 3.8V8.5h4.6" /></>,
  traces: <><rect x="3.5" y="4.5" width="11" height="3" rx="1.5" /><rect x="7.5" y="10.5" width="10" height="3" rx="1.5" /><rect x="11.5" y="16.5" width="9" height="3" rx="1.5" /><path d="M5.5 7.5V12h2M9.5 13.5V18h2" /></>,
  market: <><path d="M4.5 10v9a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-9" /><path d="M3 8.5 5 4h14l2 4.5a2.25 2.25 0 0 1-4.5.3 2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0A2.25 2.25 0 0 1 3 8.5z" /><path d="M10 20.5v-5h4v5" /></>,
  pkg: <><path d="M12 3.5 19.5 8v8L12 20.5 4.5 16V8z" /><path d="M4.8 8.2 12 12.4l7.2-4.2M12 12.4v8" /></>,
  folder: <><path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2.2h7.2a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /><path d="M3.5 10.5h17" /></>,
  upload: <><path d="M12 15.5V5M7.8 9 12 4.8 16.2 9" /><path d="M4.5 14.5v3a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5v-3" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.3 3.5 5.2 3.5 8.5s-1.1 6.2-3.5 8.5c-2.4-2.3-3.5-5.2-3.5-8.5s1.1-6.2 3.5-8.5z" /></>,
  db: <><ellipse cx="12" cy="6" rx="7.5" ry="2.8" /><path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" /></>,
  link: <><path d="M10.5 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1" /><path d="M13.5 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1" /></>,
  cloud: <path d="M7.5 18.5a4 4 0 0 1-.4-8 5.5 5.5 0 0 1 10.6 1.3 3.4 3.4 0 0 1-.7 6.7z" />,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />{dot(12, 15.5)}</>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  users: <><circle cx="9" cy="8.5" r="3.2" /><path d="M3.5 19.5c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.5 14.9c1.6.6 2.7 2.2 3 4.6" /></>,
  puzzle: <path d="M6 4.5h3a1.8 1.8 0 1 1 3.6 0H17a1.5 1.5 0 0 1 1.5 1.5v3.2a1.8 1.8 0 1 1 0 3.6V17a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 17V6A1.5 1.5 0 0 1 6 4.5z" />,
  rows: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M7.5 9.5h9M7.5 12.5h9M7.5 15.5h5" /></>,
  check: <path d="m5.5 12.5 4 4 9-9" />,
  plus: <path d="M5 12h14M12 5v14" />,
  x: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  q: <><path d="M9.2 9.2a2.9 2.9 0 0 1 5.6.9c0 1.9-2.8 2.4-2.8 4" />{dot(12, 17.6)}</>,
};

type Badge = 'plus' | 'q' | 'x' | 'check';
type Sat = [icon: string, angle: number, ring: 0 | 1, opts?: { hero?: boolean; badge?: Badge }];
interface Scene { core: string; badge?: Badge; sats: Sat[]; sparks?: [angle: number, ring: 0 | 1, kind: 'b' | 'm'][] }

export const SCENES = {
  spaces: { core: 'spaces', badge: 'plus', sats: [['globe', -90, 0, { hero: true }], ['file', 200, 0], ['link', -20, 0], ['folder', 140, 1], ['db', 40, 1]], sparks: [[160, 0, 'b'], [10, 1, 'm']] },
  documents: { core: 'doc', badge: 'plus', sats: [['upload', -90, 0, { hero: true }], ['folder', 200, 0], ['cloud', -20, 0], ['plug', 40, 1]], sparks: [[150, 1, 'm']] },
  files: { core: 'folder', badge: 'plus', sats: [['upload', -90, 0, { hero: true }], ['doc', 205, 0], ['file', -25, 0], ['doc', 45, 1]] },
  uploadsOff: { core: 'upload', badge: 'x', sats: [['lock', -90, 0, { hero: true }], ['folder', 205, 0], ['file', -25, 0, { badge: 'x' }]] },
  versions: { core: 'clock', sats: [['doc', -90, 0, { hero: true }], ['db', 200, 0], ['check', -20, 0], ['file', 45, 1]], sparks: [[120, 0, 'm']] },
  connectors: { core: 'plug', badge: 'plus', sats: [['globe', -90, 0, { hero: true }], ['cloud', 200, 0], ['db', -20, 0], ['folder', 140, 1], ['doc', 40, 1]] },
  guardrails: { core: 'shield', badge: 'plus', sats: [['lock', -90, 0, { hero: true }], ['doc', 200, 0], ['key', -20, 0], ['globe', 45, 1]], sparks: [[150, 1, 'b']] },
  search: { core: 'search', badge: 'q', sats: [['globe', -90, 0, { hero: true }], ['file', 200, 0, { badge: 'x' }], ['link', -20, 0, { badge: 'x' }], ['folder', 140, 1], ['db', 40, 1]], sparks: [[175, 1, 'b'], [5, 1, 'b']] },
  noMatches: { core: 'search', badge: 'q', sats: [['rows', -90, 0], ['doc', 205, 0], ['tables', -25, 0]] },
  graph: { core: 'graph', badge: 'q', sats: [['spaces', -90, 0, { hero: true }], ['doc', 200, 0], ['db', -20, 0], ['link', 140, 1]] },
  agents: { core: 'agents', sats: [['globe', -90, 0, { hero: true }], ['key', 200, 0], ['link', -20, 0], ['traces', 140, 1], ['search', 40, 1]], sparks: [[100, 0, 'm'], [-160, 1, 'm']] },
  tokens: { core: 'key', badge: 'plus', sats: [['shield', -90, 0, { hero: true }], ['agents', 200, 0], ['users', -20, 0], ['lock', 45, 1]] },
  traces: { core: 'traces', sats: [['globe', -90, 0, { hero: true }], ['agents', 200, 0], ['search', -20, 0], ['db', 140, 1]], sparks: [[30, 0, 'm'], [60, 1, 'b']] },
  audit: { core: 'doc', sats: [['shield', -90, 0, { hero: true }], ['users', 200, 0], ['key', -20, 0], ['rows', 45, 1]] },
  tables: { core: 'tables', badge: 'q', sats: [['db', -90, 0, { hero: true }], ['doc', 200, 0], ['lock', -20, 0, { badge: 'x' }], ['file', 140, 1]] },
  marketplace: { core: 'market', sats: [['puzzle', -90, 0, { hero: true }], ['pkg', 200, 0], ['plug', -20, 0], ['shield', 45, 1]] },
  modules: { core: 'pkg', sats: [['puzzle', -90, 0, { hero: true }], ['plug', 200, 0], ['db', -20, 0]] },
} satisfies Record<string, Scene>;

export type SceneName = keyof typeof SCENES;

const CX = 180, CY = 112;
const RINGS = [{ rx: 150, ry: 84 }, { rx: 102, ry: 57 }];
const at = (angle: number, ring: 0 | 1) => {
  const r = RINGS[ring], a = (angle * Math.PI) / 180;
  return [CX + r.rx * Math.cos(a), CY + r.ry * Math.sin(a)];
};

function Icon({ name, x, y, size, stroke, width = 1.6 }: { name: string; x: number; y: number; size: number; stroke: string; width?: number }) {
  return (
    <svg x={x - size / 2} y={y - size / 2} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={width}
      strokeLinecap="round" strokeLinejoin="round" overflow="visible">{ICONS[name]}</svg>
  );
}

function BadgeMark({ kind, x, y, r }: { kind: Badge; x: number; y: number; r: number }) {
  const danger = kind === 'x';
  return (
    <g className={danger ? 'art-badge-danger' : 'art-badge-mint'}>
      <circle cx={x} cy={y} r={r + 2.5} className="art-badge-gap" />
      <circle cx={x} cy={y} r={r} className="art-badge" />
      <Icon name={kind} x={x} y={y} size={r * 1.3} stroke="currentColor" width={2.4} />
    </g>
  );
}

export function EmptyArt({ scene, label }: { scene: SceneName; label: string }) {
  const s: Scene = SCENES[scene];
  const id = useId().replace(/:/g, '');
  const grad = `url(#${id}g)`;
  const stops = <><stop offset="0" className="art-g1" /><stop offset=".5" className="art-g2" /><stop offset="1" className="art-g3" /></>;
  return (
    <svg className="empty-art" viewBox="0 0 360 224" role="img" aria-label={label}>
      <defs>
        <pattern id={`${id}p`} width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="1.2" cy="1.2" r="0.9" className="art-dot" /></pattern>
        <radialGradient id={`${id}m`}><stop offset="0" stopColor="#fff" /><stop offset=".55" stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        <mask id={`${id}k`}><rect width="360" height="224" fill={`url(#${id}m)`} /></mask>
        <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1="3" y1="21" x2="21" y2="3">{stops}</linearGradient>
        <linearGradient id={`${id}r`} x1="0" y1="1" x2="1" y2="0">{stops}</linearGradient>
        <linearGradient id={`${id}h`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" className="art-hero-a" /><stop offset="1" className="art-hero-b" /></linearGradient>
        <radialGradient id={`${id}o`}><stop offset="0" className="art-glow" /><stop offset="1" className="art-glow-out" /></radialGradient>
      </defs>
      <rect width="360" height="224" fill={`url(#${id}p)`} mask={`url(#${id}k)`} />
      {RINGS.map((r) => <ellipse key={r.rx} cx={CX} cy={CY} rx={r.rx} ry={r.ry} className="art-orbit" />)}
      <g className="art-spin"><circle cx={CX + RINGS[0].rx} cy={CY} r="6" className="art-spark-m art-soft" /><circle cx={CX + RINGS[0].rx} cy={CY} r="2.4" className="art-spark-m" /></g>
      <g className="art-spin art-rev"><circle cx={CX - RINGS[1].rx} cy={CY} r="5" className="art-spark-b art-soft" /><circle cx={CX - RINGS[1].rx} cy={CY} r="2" className="art-spark-b" /></g>
      {(s.sparks ?? []).map(([angle, ring, kind]) => {
        const [x, y] = at(angle, ring);
        return <g key={`${angle}${ring}`} className="art-pulse"><circle cx={x} cy={y} r="5" className={`art-spark-${kind} art-soft`} /><circle cx={x} cy={y} r="2.2" className={`art-spark-${kind}`} /></g>;
      })}
      <circle cx={CX} cy={CY} r="72" fill={`url(#${id}o)`} />
      <circle cx={CX} cy={CY} r="52" className="art-ring" />
      <circle cx={CX} cy={CY} r="42" className="art-disc" />
      <circle cx={CX} cy={CY} r="42" fill="none" stroke={`url(#${id}r)`} strokeWidth="1.4" />
      <circle cx={CX} cy={CY} r="34" className="art-ring art-dashed" />
      <Icon name={s.core} x={CX} y={CY} size={34} stroke={grad} width={1.5} />
      {s.badge && <BadgeMark kind={s.badge} x={CX + 31} y={CY + 28} r={10} />}
      {s.sats.map(([name, angle, ring, opts = {}], i) => {
        const [x, y] = at(angle, ring);
        const size = opts.hero ? 22 : ring === 0 ? 19 : 17;
        return (
          <g key={i}>
            {opts.hero ? (
              <>
                <circle cx={x} cy={y} r={size + 6} className="art-halo" />
                <circle cx={x} cy={y} r={size} fill={`url(#${id}h)`} />
                <circle cx={x} cy={y} r={size} fill="none" stroke={`url(#${id}r)`} strokeWidth="1.3" />
              </>
            ) : <circle cx={x} cy={y} r={size} className="art-sat" />}
            <Icon name={name} x={x} y={y} size={opts.hero ? size * 1.05 : size} stroke={grad} />
            {opts.badge && <BadgeMark kind={opts.badge} x={x + size * 0.72} y={y - size * 0.72} r={6.5} />}
          </g>
        );
      })}
    </svg>
  );
}
