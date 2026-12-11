// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// ASCII motion: character fields, a spinner and scrambling text, drawn in the accent gradient, paused off screen and still for reduced motion.
import { type CSSProperties, useEffect, useRef, useState } from 'react';

const RAMP = ' .·:-=+*#%';
const NOISE = '!<>-_\\/[]{}=+*^?#:.';

export type AsciiVariant = 'wave' | 'rain' | 'pulse' | 'flow' | 'scan' | 'stars' | 'bars' | 'ripple';

function still(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// One frame of a field: each cell picks a character from the ramp by a value between 0 and 1
function frame(variant: AsciiVariant, cols: number, rows: number, t: number, seed: number[]): string {
  const lines: string[] = [];
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      let v: number;
      if (variant === 'wave') {
        v = (Math.sin(x * 0.18 + t * 1.6) + Math.sin(y * 0.35 - t * 1.1) + Math.sin((x + y) * 0.09 + t * 0.7)) / 6 + 0.5;
      } else if (variant === 'rain') {
        const drop = (t * 9 + seed[x % seed.length] * rows * 3) % (rows * 2.4);
        const d = drop - y;
        v = d >= 0 && d < 7 ? 1 - d / 7 : 0.04;
      } else if (variant === 'pulse') {
        const dx = (x - cols / 2) / 2.2, dy = y - rows / 2;
        v = (Math.sin(Math.sqrt(dx * dx + dy * dy) * 0.55 - t * 2.4) + 1) / 2;
      } else if (variant === 'scan') {
        const head = (t * 18) % (cols + 40) - 20;
        const d = head - x;
        v = d >= 0 && d < 24 ? 1 - d / 24 : 0.2 + 0.06 * Math.sin(x * 0.4 + t);
      } else if (variant === 'stars') {
        const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const phase = n - Math.floor(n);
        v = phase > 0.9 ? (Math.sin(t * 2.2 + phase * 60) + 1) / 2 : phase > 0.7 ? 0.12 : 0;
      } else if (variant === 'bars') {
        const level = (Math.sin(x * 0.9 + t * 3) + Math.sin(x * 0.37 - t * 2.1) + 2) / 4;
        v = (rows - y) / rows <= level ? 0.35 + 0.65 * ((rows - y) / rows) : 0;
      } else if (variant === 'ripple') {
        const dx = (x - cols * 0.3) / 2.2, dy = y - rows / 2, ex = (x - cols * 0.75) / 2.2;
        v = (Math.sin(Math.sqrt(dx * dx + dy * dy) * 0.6 - t * 2) + Math.sin(Math.sqrt(ex * ex + dy * dy) * 0.5 - t * 1.6) + 2) / 4;
      } else {
        v = (Math.sin(x * 0.12 - t * 1.4 + Math.sin(y * 0.4 + t * 0.6) * 1.6) + 1) / 2 * (0.45 + 0.55 * ((y + 1) / rows));
      }
      line += RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.floor(v * RAMP.length)))];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

export function AsciiField({ cols = 72, rows = 12, variant = 'wave', fps = 14, className, style, label }: {
  cols?: number; rows?: number; variant?: AsciiVariant; fps?: number; className?: string; style?: CSSProperties; label?: string;
}) {
  const ref = useRef<HTMLPreElement>(null);
  const seed = useRef(Array.from({ length: 97 }, () => Math.random()));
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = frame(variant, cols, rows, 0.8, seed.current);
    if (still()) return;
    let visible = true, last = 0, raf = 0;
    const start = performance.now();
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    seen.observe(el);
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden || now - last < 1000 / fps) return;
      last = now;
      el.textContent = frame(variant, cols, rows, (now - start) / 1000, seed.current);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); seen.disconnect(); };
  }, [variant, cols, rows, fps]);
  return <pre ref={ref} className={`ascii-field${className ? ` ${className}` : ''}`} style={style} role={label ? 'img' : undefined}
    aria-label={label} aria-hidden={label ? undefined : true} />;
}

// Text that resolves out of random characters when it first appears or changes
export function Scramble({ text, duration = 520 }: { text: string; duration?: number }) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    if (still() || !text) { setShown(text); return; }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const done = Math.min(1, (now - start) / duration);
      const fixed = Math.floor(done * text.length);
      setShown(text.slice(0, fixed) + [...text.slice(fixed)].map((c) => (c === ' ' ? ' ' : NOISE[Math.floor(Math.random() * NOISE.length)])).join(''));
      if (done < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, duration]);
  return <span aria-label={text}><span aria-hidden="true">{shown}</span></span>;
}

// What a page shows while it loads: a request fanning out to the gateway's layers, one after another, in characters
const LAYERS = ['identity', 'authorization', 'request limits', 'content'];
const ROWS = [0, 2, 4, 6];
const FORK = 18, BRANCH = 9;

const fan = (t: number): string => {
  const width = FORK + BRANCH + 21;
  const grid = Array.from({ length: 7 }, () => Array<string>(width).fill(' '));
  const put = (x: number, y: number, text: string) => { for (let i = 0; i < text.length; i++) grid[y][x + i] = text[i]; };
  const cycle = 1.7, active = Math.floor(t / cycle) % LAYERS.length, local = (t % cycle) / cycle;
  put(1, 3, '[ request ]');
  for (let x = 12; x < FORK; x++) grid[3][x] = '-';
  for (let y = 0; y <= 6; y++) grid[y][FORK] = '|';
  grid[3][FORK] = '+';
  const path: [number, number][] = [];
  for (let x = 12; x < FORK; x++) path.push([x, 3]);
  const row = ROWS[active];
  for (let y = 3; y !== row; y += row > 3 ? 1 : -1) path.push([FORK, y + (row > 3 ? 1 : -1)]);
  if (row === 3) path.push([FORK, 3]);
  for (let x = FORK + 1; x < FORK + 1 + BRANCH; x++) path.push([x, row]);
  const at = Math.min(path.length - 1, Math.floor(local * 1.25 * path.length));
  LAYERS.forEach((name, i) => {
    const y = ROWS[i];
    put(FORK + 1, y, '-'.repeat(BRANCH - 1) + '>');
    const lit = i === active && local * 1.25 * path.length >= path.length - 1;
    const body = name.padEnd(16);
    put(FORK + BRANCH + 1, y, lit ? `[#${body}#]` : `[ ${body} ]`);
  });
  for (let i = 0; i <= at; i++) if (i < at) grid[path[i][1]][path[i][0]] = '=';
  grid[path[at][1]][path[at][0]] = '@';
  return grid.map((r) => r.join('').trimEnd()).join('\n');
};

const frameOfLoader = (t: number, label: string, compact: boolean): string => {
  const dots = '.'.repeat(Math.floor(t * 2) % 4).padEnd(3, ' ');
  if (compact) {
    const step = Math.floor(t * 9);
    const track = Array.from({ length: 30 }, (_, i) => ((i - step) % 6 + 6) % 6 === 0 ? '>' : '-').join('');
    return `[ request ]${track}[ ${['identity', 'authorization', 'limits', 'content'][Math.floor(t * 1.2) % 4].padEnd(13)} ]  ${label}${dots}`;
  }
  return `${fan(t)}\n\n${' '.repeat(18)}${label}${dots}`;
};

export function AsciiLoader({ label = 'checking every layer', compact = false }: { label?: string; compact?: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = frameOfLoader(0.3, label, compact);
    if (still()) return;
    const start = performance.now();
    const timer = window.setInterval(() => { if (!document.hidden) el.textContent = frameOfLoader((performance.now() - start) / 1000 + 0.3, label, compact); }, 110);
    return () => window.clearInterval(timer);
  }, [label, compact]);
  return <div className="ascii-loader" data-compact={compact || undefined} role="status" aria-label="Loading"><pre ref={ref} aria-hidden="true" /></div>;
}
