import React, { useId } from 'react';
import PluginIcon from '@site/src/components/PluginIcon';
import { FLOWS, SEQUENCES } from './data';
import styles from './styles.module.css';

const COL = 228;
const ROW = 96;
const W = 184;
const H = 66;
const ICON = 34;

// The marketplace's picture, inside the SVG
function Icon({ name, x, y }) {
  return <foreignObject x={x} y={y} width={ICON} height={ICON}><PluginIcon name={name} size={ICON} /></foreignObject>;
}

// Boxes on different rows join top to bottom, so a line never runs across a neighbour; level ones join side to side
function curve(a, b) {
  if (Math.abs(b.y - a.y) < H) {
    const dir = b.x > a.x ? 1 : -1;
    const [x1, x2] = [a.x + (dir * W) / 2, b.x - (dir * W) / 2];
    const mid = (x1 + x2) / 2;
    return { d: `M${x1} ${a.y} C${mid} ${a.y}, ${mid} ${b.y}, ${x2} ${b.y}`, x: mid, y: (a.y + b.y) / 2 };
  }
  const dir = b.y > a.y ? 1 : -1;
  const [y1, y2] = [a.y + (dir * H) / 2, b.y - (dir * H) / 2];
  const mid = (y1 + y2) / 2;
  return { d: `M${a.x} ${y1} C${a.x} ${mid}, ${b.x} ${mid}, ${b.x} ${y2}`, x: (a.x + b.x) / 2, y: mid };
}

// A line back to an earlier column on the same row goes underneath the boxes between
function under(a, b, floor) {
  const y = floor + 22;
  return { d: `M${a.x} ${a.y + H / 2} C${a.x} ${y + 8}, ${a.x - 40} ${y}, ${a.x - 90} ${y} L${b.x + 90} ${y} C${b.x + 40} ${y}, ${b.x} ${y + 8}, ${b.x} ${b.y + H / 2}`, x: (a.x + b.x) / 2 - 60, y };
}

function Arrow({ id }) {
  return (
    <marker id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
      <path d="M0 0L8 4L0 8z" className={styles.head} />
    </marker>
  );
}

function Flow({ flow }) {
  const arrow = useId().replace(/:/g, '');
  const at = Object.fromEntries(flow.nodes.map(([id, col, row]) => [id, { x: col * (flow.column || COL) + W / 2 + 4, y: row * ROW + H / 2 + 4 }]));
  const back = flow.edges.some(([from, to]) => at[to].y === at[from].y && at[to].x < at[from].x - COL);
  const width = Math.max(...Object.values(at).map((p) => p.x)) + W / 2 + (flow.group ? 22 : 4);
  const floor = Math.max(...Object.values(at).map((p) => p.y)) + H / 2;
  const height = floor + (flow.group ? 30 : 4) + (back ? 30 : 0);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ maxWidth: width, minWidth: Math.min(width, 640) }} role="img" aria-label={flow.label}>
      <defs><Arrow id={arrow} /></defs>
      {flow.group && (() => {
        const inside = flow.group.nodes.map((id) => at[id]);
        const left = Math.min(...inside.map((p) => p.x)) - W / 2 - 16;
        const top = Math.min(...inside.map((p) => p.y)) - H / 2 - 28;
        const right = Math.max(...inside.map((p) => p.x)) + W / 2 + 16;
        const bottom = Math.max(...inside.map((p) => p.y)) + H / 2 + 20;
        return (
          <g>
            <rect x={left} y={top} width={right - left} height={bottom - top} rx="16" className={styles.group} />
            <text x={left + 14} y={top + 18} className={styles.groupLabel}>{flow.group.label}</text>
          </g>
        );
      })()}
      {flow.edges.map(([from, to, label, dashed]) => {
        const a = at[from];
        const b = at[to];
        const path = a.y === b.y && b.x < a.x - COL ? under(a, b, floor) : curve(a, b);
        return (
          <g key={`${from}-${to}`}>
            <path d={path.d} className={styles.line} data-dashed={dashed ? true : undefined} markerEnd={`url(#${arrow})`} />
            {label && <text x={path.x} y={path.y - 5} className={styles.label}>{label}</text>}
          </g>
        );
      })}
      {flow.nodes.map(([id, , , title, ...lines]) => {
        const { x, y } = at[id];
        const h = Math.max(H, 34 + lines.length * 13);
        const top = y - (lines.length * 13) / 2 + 4;
        return (
          <g key={id}>
            <rect x={x - W / 2} y={y - h / 2} width={W} height={h} rx="12" className={styles.box} />
            <Icon name={flow.icons[id]} x={x - W / 2 + 10} y={y - ICON / 2} />
            <text x={x - W / 2 + 54} y={top} className={styles.title}>{title}</text>
            {lines.map((line, i) => <text key={line} x={x - W / 2 + 54} y={top + 15 + i * 13} className={styles.sub}>{line}</text>)}
          </g>
        );
      })}
    </svg>
  );
}

function Sequence({ sequence }) {
  const arrow = useId().replace(/:/g, '');
  const gap = 160;
  const x = (i) => i * gap + gap / 2;
  const width = sequence.actors.length * gap;
  const height = 100 + sequence.steps.length * 42;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ maxWidth: width, minWidth: Math.min(width, 640) }} role="img" aria-label={sequence.label}>
      <defs><Arrow id={arrow} /></defs>
      {sequence.actors.map((name, i) => (
        <g key={name}>
          <line x1={x(i)} y1="76" x2={x(i)} y2={height} className={styles.life} />
          <rect x={x(i) - 66} y="4" width="132" height="72" rx="12" className={styles.box} />
          <Icon name={sequence.icons[i]} x={x(i) - ICON / 2} y={12} />
          <text x={x(i)} y="66" className={styles.title} style={{ textAnchor: 'middle' }}>{name}</text>
        </g>
      ))}
      {sequence.steps.map(([from, to, message], n) => {
        const y = 112 + n * 42;
        const text = `${n + 1}. ${message}`;
        if (from === to) {
          const left = from > sequence.actors.length / 2;
          const side = left ? -1 : 1;
          return (
            <g key={text}>
              <path d={`M${x(from)} ${y - 12} h${side * 22} v14 h${-side * 22}`} className={styles.line} markerEnd={`url(#${arrow})`} />
              <text x={x(from) + side * 30} y={y - 1} className={styles.label} style={{ textAnchor: left ? 'end' : 'start' }}>{text}</text>
            </g>
          );
        }
        const dir = to > from ? 1 : -1;
        return (
          <g key={text}>
            <path d={`M${x(from)} ${y} L${x(to) - dir * 2} ${y}`} className={styles.line} markerEnd={`url(#${arrow})`} />
            <text x={(x(from) + x(to)) / 2} y={y - 6} className={styles.label}>{text}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function Diagram({ name }) {
  return (
    <figure className={styles.figure}>
      {FLOWS[name] ? <Flow flow={FLOWS[name]} /> : <Sequence sequence={SEQUENCES[name]} />}
    </figure>
  );
}
