// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The moving gradient that diagram lines are stroked with: stroke={`url(#${id})`}.
const COLORS = ['#0044f4', '#00fabe', '#0044f4'];  // the logo's two colours, ending where it starts so it loops

export function Beam({ id, x, y = 0, seconds = 3 }: { id: string; x: number; y?: number; seconds?: number }) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" spreadMethod="repeat" x1="0" y1="0" x2={x} y2={y}>
      {COLORS.map((color, i) => <stop key={i} offset={i / (COLORS.length - 1)} stopColor={color} />)}
      {!still && <animateTransform attributeName="gradientTransform" type="translate" from="0 0" to={`${x} ${y}`} dur={`${seconds}s`} repeatCount="indefinite" />}
    </linearGradient>
  );
}
