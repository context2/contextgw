// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Illustrations for whole-page messages: a small console window with a round state badge on its corner, in the brand color, still.
import type { ReactNode } from 'react';

export type ArtName = 'clock' | 'alert' | 'key' | 'check' | 'door';

const W = '#fff';
const g = { fill: 'none', stroke: W, strokeWidth: 3.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

// Each glyph is drawn around the badge center (150, 104)
const GLYPH: Record<ArtName, ReactNode> = {
  alert: <><path d="M150 94v11" {...g} /><circle cx="150" cy="114" r="2.2" fill={W} /></>,
  clock: <><circle cx="150" cy="104" r="10.5" {...g} /><path d="M150 98v6l4 3" {...g} /></>,
  check: <path d="M141 105l6.5 6.5L160 97" {...g} />,
  door: <path d="M141 104h16M151 97l7 7-7 7" {...g} />,
  key: <><circle cx="144.5" cy="104" r="5.5" {...g} /><path d="M150 104h11M156 104v5" {...g} /></>,
};

export function Art({ name }: { name: ArtName }) {
  return (
    <svg className="screen-art" viewBox="0 0 200 140" aria-hidden="true" focusable="false">
      <rect x="40" y="30" width="140" height="96" rx="12" fill="currentColor" opacity=".1" />
      <rect x="30" y="20" width="140" height="96" rx="12" fill="var(--color-kumo-base)" stroke="currentColor" strokeOpacity=".3" strokeWidth="2" />
      <path d="M30 44h140" stroke="currentColor" strokeOpacity=".18" strokeWidth="2" />
      <circle cx="44" cy="32" r="3" fill="currentColor" opacity=".35" />
      <circle cx="55" cy="32" r="3" fill="currentColor" opacity=".35" />
      <circle cx="66" cy="32" r="3" fill="currentColor" opacity=".35" />
      <rect x="44" y="56" width="62" height="8" rx="4" fill="currentColor" opacity=".22" />
      <rect x="44" y="72" width="96" height="8" rx="4" fill="currentColor" opacity=".12" />
      <rect x="44" y="88" width="50" height="8" rx="4" fill="currentColor" opacity=".12" />
      <circle cx="150" cy="104" r="26" fill="var(--color-kumo-base)" />
      <circle cx="150" cy="104" r="22" fill="currentColor" />
      {GLYPH[name]}
    </svg>
  );
}
