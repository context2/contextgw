// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The page loading picture: a ring of characters with a highlight travelling round it, the hotter characters in the gateway's gradient
import { useEffect, useRef } from 'react';

const RAMP = ' .:-=+*#%@', CELL = 1.8;

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The ring: a soft filled edge on a square footing, lit where the highlight passes
function orb(cols: number, rows: number, t: number): string {
  const lines: string[] = [], radius = Math.min(cols * CELL, rows) / 2;
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const px = (x + 0.5 - cols / 2) * CELL, py = y + 0.5 - rows / 2, d = Math.hypot(px, py) / radius;
      const edge = 1 - smooth(0.9, 1.04, d), rim = smooth(0.72, 0.96, d) * edge;
      const sweep = 0.5 + 0.5 * Math.cos(Math.atan2(py, px) - t * 1.6);
      const heat = Math.max(0, Math.min(0.999, 0.12 * (1 - d) * (d < 1.04 ? 1 : 0) + rim * (0.4 + 0.6 * sweep)));
      line += heat < 0.06 ? ' ' : RAMP[Math.floor(heat * RAMP.length)];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

export function Loading({ compact = false }: { compact?: boolean }) {
  const cols = compact ? 18 : 22, rows = compact ? 10 : 12;
  const grey = useRef<HTMLPreElement>(null), lit = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const els = [grey.current, lit.current];
    if (!els[0] || !els[1]) return;
    const paint = (t: number) => {
      const text = orb(cols, rows, t);
      els[0]!.textContent = text;
      els[1]!.textContent = text.replace(/[^*#%@\n]/g, ' ');  // the hotter half of the characters take the gradient
    };
    paint(0.6);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = performance.now();
    const timer = window.setInterval(() => { if (!document.hidden) paint((performance.now() - start) / 1000 + 0.6); }, 62);
    return () => window.clearInterval(timer);
  }, [cols, rows]);
  return (
    <div className="orb-loader" data-compact={compact || undefined} role="status" aria-label="Loading">
      <div className="orb-stack" aria-hidden="true">
        <pre ref={grey} className="orb orb-grey" />
        <pre ref={lit} className="orb orb-lit" />
      </div>
    </div>
  );
}
