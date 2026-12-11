// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// A small animated ASCII scene beside each page's title, drawn for what the page is about: packets crossing the gateway,
// a request through the guardrails, a cursor down a table. Paused off screen, still for reduced motion.
import { useEffect, useRef } from 'react';

type Scene = (t: number) => string[];

const tick = (t: number, speed = 6) => Math.floor(t * speed);
// A run of dashes with packets travelling along it
const track = (n: number, t: number, shift = 0, gap = 5) => {
  const cells = Array.from({ length: n }, () => '-');
  for (let k = 0; k < n; k += gap) cells[(k + tick(t, 5) + shift) % n] = '>';
  return cells.join('');
};
const pick = <T,>(list: T[], t: number, speed = 1) => list[Math.floor(t * speed) % list.length];
const typed = (text: string, t: number, speed = 9) => text.slice(0, Math.min(text.length, Math.floor(t * speed)));

const LOG = ['200 search        claude', '200 fetch_document dev-bot', '403 query_table    guest', '200 recall        claude',
  '200 list_spaces    ops-bot', '200 search        support', '500 ingest         sync', '200 augment        claude'];
const KEYS = ['id', 'authz', 'limits', 'content'];

const SCENES: Partial<Record<string, Scene>> = {
  Overview: (t) => [
    ` [o_o]${track(9, t)}+---------+${track(9, t, 3)}[ docs ]`,
    ` [o_o]${track(9, t, 2)}| CONTEXT |${track(9, t, 5)}[ sql  ]`,
    ` [o_o]${track(9, t, 4)}| GATEWAY |${track(9, t, 1)}[ wiki ]`,
    `  agents  ${' '.repeat(9)}+---------+${' '.repeat(9)} spaces`,
  ],
  Spaces: (t) => {
    const open = tick(t, 1.5) % 3;
    return [0, 1, 2].map((i) => (i === open ? ` |__| .--------.  <- ${pick(['readme', 'policy', 'runbook'], t, 1.5)}.md` : ' |__| |########|')).concat(['  3 spaces, read by group']);
  },
  Tables: (t) => {
    const row = tick(t, 1.6) % 3;
    const rows = [['0.2.7', '12-11', 'platform'], ['0.2.6', '12-11', 'platform'], ['0.2.5', '12-11', 'identity']];
    return ['+-------+-------+----------+', '| ver   | date  | owner    |', '+-------+-------+----------+',
      ...rows.map((r, i) => `${i === row ? '>' : ' '}| ${r[0].padEnd(5)} | ${r[1]} | ${r[2].padEnd(8)} |${i === row ? '<' : ' '}`), '+-------+-------+----------+'];
  },
  Graph: (t) => {
    const n = tick(t, 2) % 4;
    const node = (i: number, name: string) => (n === i ? `(*${name}*)` : `( ${name} )`);
    return [`  ${node(0, 'a')}-----${node(1, 'b')}`, '    |  \\       / |', '    |    \\   /   |', `  ${node(2, 'c')}-----${node(3, 'd')}`, `  ${'.'.repeat((tick(t, 2) % 3) + 1)} following links`];
  },
  Connect: (t) => {
    const gap = Math.abs(((tick(t, 2) % 8) - 4)) ;
    return [` .--.${'='.repeat(6)}[ ]${' '.repeat(gap)}[ ]${'='.repeat(6)}.--.`, ` '--'${' '.repeat(7 + gap + 3)}'--'`, `  agent ${gap === 0 ? '  connected  ' : ' connecting' + '.'.repeat(1 + (tick(t, 2) % 3))}`];
  },
  Agents: (t) => {
    const eyes = tick(t, 0.7) % 6 === 0 ? '-_-' : 'o_o';
    const bulb = tick(t, 2) % 2 ? '*' : 'o';
    return [`    ${bulb}`, '    |', `  .-+-.     .-+-.     .-+-.`, ` ( ${eyes} )   ( ${eyes} )   ( ${tick(t, 1) % 5 === 0 ? '-_-' : 'o_o'} )`, `  '---'     '---'     '---'`, '  claude   dev-bot   support'];
  },
  Playground: (t) => {
    const cycle = t % 9;
    const q = typed('how do I roll back a release?', cycle);
    const done = cycle > 4;
    return [`> ${q}${tick(t, 2) % 2 ? '_' : ' '}`, '', done ? ' [1] 0.92  Rolling back' : '', cycle > 5.5 ? ' [2] 0.88  Canary releases' : '', cycle > 7 ? ' [3] 0.74  Deploying a service' : ''];
  },
  Guardrails: (t) => {
    const len = 4 * 9 + 6;
    const p = tick(t, 7) % (len + 6);
    const segs = KEYS.map((k, i) => {
      const at = 4 + i * 9;
      const hot = p >= at && p < at + 8;
      return hot ? `[#${k.slice(0, 5).padEnd(5)}#]` : `[ ${k.slice(0, 5).padEnd(5)} ]`;
    });
    const line = `o -${segs.join('-')}-> ok`;
    const marker = ' '.repeat(Math.min(p, line.length - 1)) + '@';
    return [marker, line, `   ${p > len ? 'allowed' : 'checking' + '.'.repeat(1 + (tick(t, 3) % 3))}`];
  },
  Access: (t) => {
    const open = tick(t, 0.8) % 2 === 0;
    return [open ? '   .--.' : '   .--.', open ? '  /    ' : '  |  |', ' .-------.', ' | :   : |', ` |  ___  |   ${open ? 'granted' : 'denied '}`, " '-------'"];
  },
  'Audit Log': (t) => {
    const start = tick(t, 1.5);
    return Array.from({ length: 6 }, (_, i) => `${i === 5 ? '>' : ' '} ${LOG[(start + i) % LOG.length]}`);
  },
  Traces: (t) => {
    const grow = (tick(t, 4) % 24) / 24;
    const bar = (start: number, len: number) => ' '.repeat(start) + '='.repeat(Math.max(1, Math.round(len * Math.min(1, grow * 1.4)))) ;
    return ['search      ' + bar(0, 20), ' embed      ' + bar(2, 6), ' retrieve   ' + bar(8, 9), ' rerank     ' + bar(16, 4), ' guardrails ' + bar(19, 3)];
  },
  Quality: (t) => {
    const ramp = ' .:-=+*#%@';
    return [0, 1, 2].map((r) => Array.from({ length: 40 }, (_, x) => {
      const v = (Math.sin(x * 0.5 + t * 2 + r) + Math.sin(x * 0.17 - t) + 2) / 4;
      return ramp[Math.min(ramp.length - 1, Math.floor(v * ramp.length))];
    }).join('')).concat([` score ${(0.82 + Math.sin(t) * 0.04).toFixed(2)}`]);
  },
  Marketplace: (t) => {
    const lit = tick(t, 3) % 4;
    return ['  .-------------------.', '  |  M A R K E T      |', "  '-------------------'", '   ' + [0, 1, 2, 3].map((i) => (i === lit ? '[x]' : '[ ]')).join(' ') + '  <- plug in'];
  },
  Models: (t) => {
    const hot = tick(t, 4) % 9;
    const cell = (i: number) => (i === hot ? '[##]' : '[..]');
    return [0, 1, 2].map((r) => ' ' + [0, 1, 2].map((c) => cell(r * 3 + c)).join('-')).concat(['   ' + typed('embed . rerank . rewrite', t % 8, 5)]);
  },
  Runtime: (t) => {
    const pulse = '_____/\\____/\\/\\___';
    const off = tick(t, 8) % pulse.length;
    const line = (pulse + pulse + pulse).slice(off, off + 34);
    return [' ' + line.replace(/_/g, ' '), ' ' + line.replace(/[/\\]/g, ' ').replace(/_/g, '_'), ` up ${String(Math.floor(t) % 60).padStart(2, '0')}s  ok`];
  },
  Settings: (t) => {
    const slider = (label: string, speed: number, shift: number) => {
      const pos = Math.floor(((Math.sin(t * speed + shift) + 1) / 2) * 20);
      return ` ${label.padEnd(8)}${'-'.repeat(pos)}(o)${'-'.repeat(20 - pos)}`;
    };
    return [slider('limits', 0.8, 0), slider('chunks', 0.6, 2), slider('rerank', 1, 4)];
  },
};

export function PageArt({ title }: { title: string }) {
  const ref = useRef<HTMLPreElement>(null);
  const scene: Scene | undefined = SCENES[title];
  useEffect(() => {
    const el = ref.current;
    if (!el || !scene) return;
    const draw = (t: number) => { el.textContent = scene(t).join('\n'); };
    draw(1.2);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let visible = true;
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    seen.observe(el);
    const start = performance.now();
    const timer = window.setInterval(() => { if (visible && !document.hidden) draw((performance.now() - start) / 1000 + 1.2); }, 140);
    return () => { window.clearInterval(timer); seen.disconnect(); };
  }, [scene]);
  return scene ? <pre ref={ref} className="page-art" aria-hidden="true" /> : null;
}
