import React, { useEffect, useState } from 'react';

// The moving gradient that diagram lines are stroked with: stroke={`url(#${id})`}.
const COLORS = ['var(--pi-from)', 'var(--pi-mid)', 'var(--pi-to)', 'var(--pi-from)']; // the console's gradient; ends where it starts, so it loops

export default function Beam({ id, x, y = 0, seconds = 3 }) {
  const [moving, setMoving] = useState(false);
  useEffect(() => setMoving(!window.matchMedia('(prefers-reduced-motion: reduce)').matches), []);
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" spreadMethod="repeat" x1="0" y1="0" x2={x} y2={y}>
      {COLORS.map((color, i) => <stop key={i} offset={i / (COLORS.length - 1)} style={{ stopColor: color }} />)}
      {moving && <animateTransform attributeName="gradientTransform" type="translate" from="0 0" to={`${x} ${y}`} dur={`${seconds}s`} repeatCount="indefinite" />}
    </linearGradient>
  );
}
