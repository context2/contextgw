// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// ASCII motion: character fields, a spinner and scrambling text, drawn in the accent gradient, paused off screen and still for reduced motion.
import { type CSSProperties, useEffect, useRef, useState } from 'react';

const RAMP = ' .·:-=+*#%';
const NOISE = '!<>-_\\/[]{}=+*^?#:.';

export type AsciiVariant = 'wave' | 'rain' | 'pulse' | 'flow' | 'scan' | 'stars' | 'bars' | 'ripple' | 'donut';

function still(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// A spinning torus, lit from above and in front: the classic, drawn with the ramp's characters
const SHADE = '.,-~:;=!*#$@';
function donut(cols: number, rows: number, t: number): string {
  const out = Array.from({ length: rows * cols }, () => ' ');
  const depth = new Array<number>(rows * cols).fill(0);
  const a = t * 1.1, b = t * 0.7;
  const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
  const scale = Math.min(cols / 2.3, rows * 1.05);
  for (let theta = 0; theta < 6.283; theta += 0.07) {
    const [ct, st] = [Math.cos(theta), Math.sin(theta)];
    for (let phi = 0; phi < 6.283; phi += 0.02) {
      const [cp, sp] = [Math.cos(phi), Math.sin(phi)];
      const h = ct + 2, d = 1 / (sp * h * sa + st * ca + 5);
      const tt = sp * h * ca - st * sa;
      const x = Math.floor(cols / 2 + scale * 1.0 * d * (cp * h * cb - tt * sb));
      const y = Math.floor(rows / 2 + scale * 0.5 * d * (cp * h * sb + tt * cb));
      const lum = Math.floor(8 * ((st * sa - sp * ct * ca) * cb - sp * ct * sa - st * ca - cp * ct * sb));
      const at = x + cols * y;
      if (y >= 0 && y < rows && x >= 0 && x < cols && d > depth[at]) { depth[at] = d; out[at] = SHADE[Math.max(0, Math.min(SHADE.length - 1, lum))]; }
    }
  }
  const lines: string[] = [];
  for (let y = 0; y < rows; y++) lines.push(out.slice(y * cols, (y + 1) * cols).join(''));
  return lines.join('\n');
}

// One frame of a field: each cell picks a character from the ramp by a value between 0 and 1
function frame(variant: AsciiVariant, cols: number, rows: number, t: number, seed: number[]): string {
  if (variant === 'donut') return donut(cols, rows, t);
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

// What a page shows while it loads: a torus spinning in the accent gradient, centred where the page will be
export function AsciiLoader({ compact = false }: { compact?: boolean }) {
  return (
    <div className="ascii-loader" data-compact={compact || undefined} role="status" aria-label="Loading">
      <AsciiField cols={compact ? 34 : 64} rows={compact ? 14 : 26} variant="donut" fps={18} />
    </div>
  );
}
