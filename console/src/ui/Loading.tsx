// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The page loading picture: a small flame in characters that starts grey, and its hotter characters take the gateway's gradient as it burns
import { useEffect, useRef } from 'react';

const FLAME = ' .:^*x$#@';

// The flame: wide at the foot, tapering and licking sideways as it climbs, hottest at its core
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

export function Loading({ compact = false }: { compact?: boolean }) {
  const cols = compact ? 16 : 24, rows = compact ? 8 : 13;
  const grey = useRef<HTMLPreElement>(null), lit = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const els = [grey.current, lit.current];
    if (!els[0] || !els[1]) return;
    const paint = (t: number) => {
      const text = fire(cols, rows, t);
      els[0]!.textContent = text;
      els[1]!.textContent = text.replace(/[^x$#@\n]/g, ' ');  // the hotter half of the characters take the gradient
    };
    paint(0.6);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = performance.now();
    const timer = window.setInterval(() => { if (!document.hidden) paint((performance.now() - start) / 1000 + 0.6); }, 62);
    return () => window.clearInterval(timer);
  }, [cols, rows]);
  return (
    <div className="flame-loader" data-compact={compact || undefined} role="status" aria-label="Loading">
      <div className="flame-stack" aria-hidden="true">
        <pre ref={grey} className="flame flame-grey" />
        <pre ref={lit} className="flame flame-lit" />
      </div>
    </div>
  );
}
