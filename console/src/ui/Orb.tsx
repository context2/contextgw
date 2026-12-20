// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// An avatar drawn from a name: a dithered two-tone gradient, the same every time for the same name.
import { useId } from 'react';

const CELLS = 24;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const hash = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

export function Orb({ name, size = 28 }: { name: string; size?: number }) {
  const clip = useId();
  const hue = hash(name) % 360;
  let dots = '';
  for (let y = 0; y < CELLS; y += 1) {
    for (let x = 0; x < CELLS; x += 1) {
      // darker toward the bottom left, lighter toward the top right
      const depth = ((CELLS - 1 - x + y) / (2 * (CELLS - 1)) - 0.2) / 0.6;
      if (depth > (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16) dots += `M${x} ${y}h1v1h-1z`;
    }
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${CELLS} ${CELLS}`} aria-hidden="true" style={{ flexShrink: 0, display: 'block' }}>
      <clipPath id={clip}><circle cx={CELLS / 2} cy={CELLS / 2} r={CELLS / 2} /></clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width={CELLS} height={CELLS} fill={`hsl(${hue} 95% 76%)`} />
        <path d={dots} fill={`hsl(${hue} 68% 40%)`} />
      </g>
    </svg>
  );
}
