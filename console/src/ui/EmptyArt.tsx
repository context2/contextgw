// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// An empty state's picture on the page's own surface: halftone dots, dotted orbits, a glowing hub and five badges.
import { useId } from 'react';
import type { IconType } from 'react-icons';
import {
  PiAppWindow, PiCheck, PiClipboardText, PiClock, PiDatabase, PiEnvelopeSimple, PiFileText, PiFolderSimple, PiKey,
  PiLightning, PiLink, PiMagnifyingGlass, PiPlugsConnected, PiPulse, PiRobot, PiShieldCheck, PiTray, PiUsers, PiWarning,
} from 'react-icons/pi';

// What is empty to the hub's icon and its five badges; the first badge is the filled one
const SCENES: Record<string, [IconType, IconType[]]> = {
  spaces: [PiTray, [PiMagnifyingGlass, PiFileText, PiDatabase, PiClipboardText, PiFolderSimple]],
  skills: [PiLightning, [PiRobot, PiFileText, PiShieldCheck, PiClipboardText, PiMagnifyingGlass]],
  agents: [PiRobot, [PiKey, PiClock, PiDatabase, PiMagnifyingGlass, PiLightning]],
  apps: [PiAppWindow, [PiPlugsConnected, PiCheck, PiEnvelopeSimple, PiRobot, PiLightning]],
  traces: [PiPulse, [PiMagnifyingGlass, PiAppWindow, PiDatabase, PiFileText, PiLightning]],
  search: [PiMagnifyingGlass, [PiFileText, PiFolderSimple, PiDatabase, PiClipboardText, PiLightning]],
  invitations: [PiEnvelopeSimple, [PiUsers, PiCheck, PiClock, PiLink, PiFileText]],
  error: [PiWarning, [PiLink, PiClock, PiDatabase, PiMagnifyingGlass, PiLightning]],
  other: [PiTray, [PiUsers, PiShieldCheck, PiClipboardText, PiFileText, PiLightning]],
};
const ALIASES: Record<string, string> = { noMatches: 'search' };

const W = 360, H = 300, CX = 180, CY = 150;
// Angle, orbit radius and diameter of each badge: uneven on purpose, like a composed scene
const SPOTS = [[-90, 108, 44], [-162, 106, 36], [-22, 114, 38], [58, 106, 31], [124, 110, 42]] as const;

// The dots come from a fixed seed, so every render draws the same picture
function stage() {
  let s = 5;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const grid: { x: number; y: number; r: number; o: number }[] = [];
  for (let x = 0; x < W; x += 7) for (let y = 0; y < H; y += 7) {
    const d = Math.hypot((x - CX) / 150, (y - CY) / 125);
    if (d > 1 || d < 0.38) continue;
    const k = (1 - d) ** 1.4;
    if (rnd() > 0.35 + k * 0.7) continue;
    grid.push({ x, y, r: 0.5 + k * 1.15 * (0.6 + rnd() * 0.6), o: 0.25 + k * 0.75 });
  }
  const specks = Array.from({ length: 34 }, () => {
    const a = rnd() * 6.283, r = 70 + rnd() * 120, white = rnd() > 0.55;
    return { x: CX + Math.cos(a) * r * 1.2, y: CY + Math.sin(a) * r * 0.9, r: 0.5 + rnd() * 1.1, white, delay: rnd() * 4.5 };
  });
  return { grid, specks };
}
const STAGE = stage();

export function EmptyArt({ art }: { art?: string }) {
  const u = useId().replace(/:/g, '');
  const [Hub, badges] = SCENES[ALIASES[art ?? ''] ?? art ?? ''] ?? SCENES.other;
  return (
    <svg className="empty-art" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${u}-glow`}><stop offset="0" stopColor="#4f86f7" stopOpacity=".22" /><stop offset=".55" stopColor="#4f86f7" stopOpacity=".06" /><stop offset="1" stopColor="#4f86f7" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${u}-hub`} x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stopColor="#7aa6ff" /><stop offset="1" stopColor="#3f6fe0" /></linearGradient>
        <radialGradient id={`${u}-shine`} cx=".35" cy=".25" r=".7"><stop offset="0" stopColor="#fff" stopOpacity=".30" /><stop offset=".7" stopColor="#fff" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx={CX} cy={CY} rx="170" ry="140" fill={`url(#${u}-glow)`} />
      <g className="ea-field">
        {STAGE.grid.map((d) => <circle key={`${d.x}-${d.y}`} className="ea-dot" cx={d.x} cy={d.y} r={d.r.toFixed(2)} opacity={d.o.toFixed(2)} />)}
      </g>
      <g className="ea-spin ea-ring-a"><circle className="ea-ring ea-r1" cx={CX} cy={CY} r="108" /></g>
      <g className="ea-spin ea-ring-b"><circle className="ea-ring ea-r2" cx={CX} cy={CY} r="78" /><circle className="ea-ring ea-r2" cx={CX} cy={CY} r="148" /></g>
      {STAGE.specks.map((s, i) => (
        <circle key={i} className={`ea-twinkle ${s.white ? 'ea-ink' : 'ea-dot'}`} style={{ animationDelay: `${s.delay.toFixed(2)}s` }}
          cx={s.x.toFixed(1)} cy={s.y.toFixed(1)} r={s.r.toFixed(1)} />
      ))}
      <g className="ea-spin ea-orbit">
        {badges.map((Glyph, k) => {
          const [deg, rad, d] = SPOTS[k];
          const a = (deg * Math.PI) / 180, r = d / 2, box = d * 0.46, main = k === 0;
          return (
            <g key={k} transform={`translate(${(CX + Math.cos(a) * rad).toFixed(1)} ${(CY + Math.sin(a) * rad).toFixed(1)})`}>
              <g className="ea-counter">
                {main && <circle className="ea-halo" r={r + 6} />}
                <circle className={main ? 'ea-badge-main' : 'ea-badge'} r={r} />
                <Glyph className={main ? 'ea-icon-on' : 'ea-icon'} x={-box / 2} y={-box / 2} size={box} />
              </g>
            </g>
          );
        })}
      </g>
      <g className="ea-hub">
        <circle cx={CX} cy={CY} r="50" fill={`url(#${u}-hub)`} style={{ filter: 'drop-shadow(0 6px 22px rgba(79,134,247,.55))' }} />
        <circle cx={CX} cy={CY} r="50" fill={`url(#${u}-shine)`} />
        <circle cx={CX} cy={CY} r="41" fill="none" stroke="#fff" strokeOpacity=".32" strokeWidth="1" />
        <Hub className="ea-icon-on" x={CX - 17} y={CY - 17} size={34} />
      </g>
    </svg>
  );
}
