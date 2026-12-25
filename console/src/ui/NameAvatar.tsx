// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The one avatar: a filled halftone pattern generated from the name for a person (circle) or an organization (rounded
// square), an icon for an agent, a group or an app. One colour for everyone; only the pattern changes with the name.
import { Avatar } from '@wso2/oxygen-ui';
import { looksLikeEmail } from './principals';
import { RailIcon } from './RailIcon';

const LIGHT = '#c9d3ff';
const DARK = '#3d5afe';
const hash = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const GRID = 14;

/** Squares of a dithered gradient: its direction, reach and offset all come from the name. */
function squares(name: string): { x: number; y: number; s: number }[] {
  const h = hash(name || '?');
  const angle = ((h & 7) * Math.PI) / 4 + ((h >>> 3) & 3) * (Math.PI / 16);
  const reach = 0.7 + ((h >>> 5) & 7) * 0.05;
  const shift = (((h >>> 8) & 15) / 15 - 0.5) * 0.5;
  const phase = h >>> 12;
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  const out: { x: number; y: number; s: number }[] = [];
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
    const u = ((x + 0.5) / GRID - 0.5) * dx + ((y + 0.5) / GRID - 0.5) * dy;
    const t = Math.min(1, Math.max(0, (u / reach + 0.5 + shift)));
    const cut = (BAYER[((y + (phase & 3)) % 4) * 4 + ((x + ((phase >>> 2) & 3)) % 4)] + 0.5) / 16;
    if (t > cut) out.push({ x, y, s: t > 0.92 ? 1.02 : 0.45 + 0.55 * t });
  }
  return out;
}

const pattern = (name: string) => squares(name).map(({ x, y, s }) => `<rect x="${(x + (1 - s) / 2).toFixed(2)}" y="${(y + (1 - s) / 2).toFixed(2)}" width="${s.toFixed(2)}" height="${s.toFixed(2)}"/>`).join('');

/** The same pattern as an image address, for library components that take an avatar URL. */
export function avatarUri(name: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}"><rect width="${GRID}" height="${GRID}" fill="${LIGHT}"/>`
    + `<g fill="${DARK}" shape-rendering="crispEdges">${pattern(name)}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

type AvatarKind = 'person' | 'agent' | 'group' | 'app' | 'org';
const ICON: Partial<Record<AvatarKind, string>> = { agent: 'agents', group: 'groups', app: 'apps' };

export function NameAvatar({ name, kind = 'person', size = 32 }: { name: string; kind?: AvatarKind; size?: number }) {
  const icon = kind === 'agent' && looksLikeEmail(name) ? null : ICON[kind] ?? null;  // a person's own session shows as them
  return (
    <Avatar aria-hidden="true" variant={kind === 'org' ? 'rounded' : 'circular'}
      sx={(t) => ({
        width: size, height: size, flexShrink: 0, borderRadius: kind === 'org' ? `${Math.round(size * 0.26)}px` : '50%', overflow: 'hidden',
        bgcolor: icon ? 'rgb(61 90 254 / 0.14)' : LIGHT, color: '#1735f4', ...(icon ? t.applyStyles('dark', { bgcolor: 'rgb(123 147 255 / 0.22)', color: '#93a8ff' }) : {}),
      })}>
      {icon ? <RailIcon name={icon} size={Math.round(size * 0.55)} /> : (
        <svg viewBox={`0 0 ${GRID} ${GRID}`} width="100%" height="100%" shapeRendering="crispEdges" fill={DARK}
          dangerouslySetInnerHTML={{ __html: pattern(name) }} />
      )}
    </Avatar>
  );
}
