// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The page loading picture: a ring of characters with a highlight travelling round it, the hotter characters in the gateway's gradient
import { useEffect, useRef, useState } from 'react';

const RAMP = ' .:-=+*#%@';
const DIAMETER = { full: 176, compact: 112 };  // pixels across, whatever the font's cell shape

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

interface Grid { cols: number; rows: number; w: number; h: number }  // characters across and down, and one character's size in pixels

// The ring: a soft edge, lit where the highlight passes. Distances are in pixels, so a tall character cell still draws a circle.
function orb({ cols, rows, w, h }: Grid, t: number): string {
  const lines: string[] = [], radius = Math.min(cols * w, rows * h) / 2;
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const px = (x + 0.5 - cols / 2) * w, py = (y + 0.5 - rows / 2) * h, d = Math.hypot(px, py) / radius;
      const edge = 1 - smooth(0.9, 1.04, d), rim = smooth(0.72, 0.96, d) * edge;
      const sweep = 0.5 + 0.5 * Math.cos(Math.atan2(py, px) - t * 1.6);
      const heat = Math.max(0, Math.min(0.999, rim * (0.4 + 0.6 * sweep)));  // the ring only: nothing in the middle
      line += heat < 0.06 ? ' ' : RAMP[Math.floor(heat * RAMP.length)];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

function fit(pre: HTMLElement, diameter: number): Grid {
  const probe = document.createElement('span');
  probe.textContent = 'M';
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
  pre.appendChild(probe);
  const box = probe.getBoundingClientRect();
  probe.remove();
  const w = box.width || 8.4, h = box.height || 15.4;
  return { cols: Math.max(8, Math.round(diameter / w)), rows: Math.max(8, Math.round(diameter / h)), w, h };
}

export function Loading({ compact = false }: { compact?: boolean }) {
  const grey = useRef<HTMLPreElement>(null), lit = useRef<HTMLPreElement>(null);
  const [grid, setGrid] = useState<Grid | null>(null);
  const diameter = compact ? DIAMETER.compact : DIAMETER.full;
  useEffect(() => {  // measured from the real font, and again once the web font has loaded
    const measure = () => { if (grey.current) setGrid(fit(grey.current, diameter)); };
    measure();
    void document.fonts?.ready.then(measure);
  }, [diameter]);
  useEffect(() => {
    const els = [grey.current, lit.current];
    if (!grid || !els[0] || !els[1]) return;
    const paint = (t: number) => {
      const text = orb(grid, t);
      els[0]!.textContent = text;
      els[1]!.textContent = text.replace(/[^*#%@\n]/g, ' ');  // the hotter half of the characters take the gradient
    };
    paint(0.6);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = performance.now();
    const timer = window.setInterval(() => { if (!document.hidden) paint((performance.now() - start) / 1000 + 0.6); }, 62);
    return () => window.clearInterval(timer);
  }, [grid]);
  return (
    <div className="orb-loader" data-compact={compact || undefined} role="status" aria-label="Loading">
      <div className="orb-stack" aria-hidden="true" style={{ width: diameter, height: diameter }}>
        <pre ref={grey} className="orb orb-grey" />
        <pre ref={lit} className="orb orb-lit" />
      </div>
    </div>
  );
}
