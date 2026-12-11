// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// ASCII motion: character fields, a spinner and scrambling text, drawn in the accent gradient, paused off screen and still for reduced motion.
import { type CSSProperties, useEffect, useRef, useState } from 'react';

const RAMP = ' .·:-=+*#%';
const NOISE = '!<>-_\\/[]{}=+*^?#:.';

export type AsciiVariant = 'wave' | 'rain' | 'pulse' | 'flow' | 'scan' | 'stars' | 'bars' | 'ripple' | 'fire';

function still(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// A small flame: wide at the foot, tapering and licking sideways as it climbs, hottest at its core
const FLAME = ' .:^*x$#@';
function fire(cols: number, rows: number, t: number): string {
  const lines: string[] = [];
  const mid = (cols - 1) / 2;
  for (let y = 0; y < rows; y++) {
    const up = (rows - 1 - y) / rows;  // 0 at the foot, 1 at the tip
    const sway = (Math.sin(up * 6 - t * 5) * 1.6 + Math.sin(up * 2.7 - t * 2.1) * 1.2) * up ** 1.4;
    let line = '';
    for (let x = 0; x < cols; x++) {
      const tongue = 0.78 + 0.32 * ((Math.sin(x * 1.1 + t * 7 - up * 6) + Math.sin(x * 0.45 - t * 4.3 + up * 4) + 2) / 4);
      const reach = (cols * 0.44 * Math.sqrt(1 - up) * (1 - 0.35 * up * up) + 0.3) * tongue * (up < 0.12 ? 0.88 + up : 1);
      const off = Math.abs(x - mid - sway) / reach;
      const flicker = (Math.sin(x * 1.3 + t * 9 - up * 8) + Math.sin(x * 0.7 - t * 6.5 + up * 5) + 2) / 4;
      const heat = Math.max(0, 1 - off * off) ** 0.8 * (1 - up * 0.5) * (0.62 + 0.38 * flicker);
      line += FLAME[Math.max(0, Math.min(FLAME.length - 1, Math.floor(heat * FLAME.length * 1.1)))];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

// One frame of a field: each cell picks a character from the ramp by a value between 0 and 1
function frame(variant: AsciiVariant, cols: number, rows: number, t: number, seed: number[]): string {
  if (variant === 'fire') return fire(cols, rows, t);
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

// What a page shows while it loads: a small flame flickering in the accent gradient, centred where the page will be
export function AsciiLoader({ compact = false }: { compact?: boolean }) {
  return (
    <div className="ascii-loader" data-compact={compact || undefined} role="status" aria-label="Loading">
      <AsciiField cols={compact ? 16 : 26} rows={compact ? 8 : 13} variant="fire" fps={16} />
    </div>
  );
}
