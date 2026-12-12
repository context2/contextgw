// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The rail's and header's icons on one 24px grid, in the text color, drawn at 20px with a 1.5px line (1.8 on the grid); the CSS gives the current and hovered item <RailGradient />.
import type { ReactNode } from 'react';

const dot = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="1.1" fill="currentColor" stroke="none" />;

const ART: Record<string, ReactNode> = {
  overview: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></>,
  spaces: <><path d="M12 6.5C10.3 5 7.8 4.5 4 4.5v13c3.8 0 6.3.5 8 2 1.7-1.5 4.2-2 8-2v-13c-3.8 0-6.3.5-8 2z" /><path d="M12 6.5v13" /></>,
  graph: <><circle cx="6" cy="17.5" r="2.5" /><circle cx="18" cy="17.5" r="2.5" /><circle cx="12" cy="5.8" r="2.5" /><path d="m10.8 8-3.6 7.2M13.2 8l3.6 7.2M8.5 17.5h7" /></>,
  connect: <><path d="M9 3.5v4M15 3.5v4M6.5 7.5h11v3.8a5.5 5.5 0 0 1-11 0zM12 16.8v3.7" /></>,
  agents: <><rect x="4" y="8" width="16" height="12" rx="4" /><path d="M12 8V5M2 13v2M22 13v2M9.5 16.5h5" /><circle cx="12" cy="3.8" r="1.2" />{dot(9, 12.8)}{dot(15, 12.8)}</>,
  search: <><rect x="3" y="4.5" width="18" height="15" rx="3" /><path d="m7 9.5 3 2.8-3 2.8M12.8 15.5h4.4" /></>,
  guardrails: <><path d="M12 3.5 19 6v5.5c0 4.6-2.8 7.6-7 9-4.2-1.4-7-4.4-7-9V6z" /><path d="m8.8 11.8 2.3 2.3 4.3-4.4" /></>,
  access: <><circle cx="8" cy="15.5" r="4.5" /><path d="m11.3 12.3 8.2-8.2M16 7.6l2.8 2.8M13.6 10l2 2" /></>,
  audit: <><path d="M6 3.5h8.5L19 8v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1-1.5z" /><path d="M14 3.8V8.5h4.6M8.5 12.5h7M8.5 16h5" /></>,
  traces: <><rect x="3.5" y="4.5" width="11" height="3" rx="1.5" /><rect x="7.5" y="10.5" width="10" height="3" rx="1.5" /><rect x="11.5" y="16.5" width="9" height="3" rx="1.5" /><path d="M5.5 7.5V12h2M9.5 13.5V18h2" /></>,
  quality: <><path d="M4 17.5a8.5 8.5 0 1 1 16 0" /><path d="m12 14.5 4-4.5" />{dot(12, 14.8)}<path d="M7.5 20.5h9" /></>,
  marketplace: <><path d="M4.5 10v9a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-9" /><path d="M3 8.5 5 4h14l2 4.5a2.25 2.25 0 0 1-4.5.3 2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0A2.25 2.25 0 0 1 3 8.5z" /><path d="M10 20.5v-5h4v5" /></>,
  models: <><path d="M12 3.5 19.5 8v8L12 20.5 4.5 16V8z" /><path d="M4.8 8.2 12 12.4l7.2-4.2M12 12.4v8" /></>,
  settings: <><path d="M10.29 5.62 L10.62 3.31 L13.38 3.31 L13.71 5.62 L15.30 6.28 L17.17 4.88 L19.12 6.83 L17.72 8.70 L18.38 10.29 L20.69 10.62 L20.69 13.38 L18.38 13.71 L17.72 15.30 L19.12 17.17 L17.17 19.12 L15.30 17.72 L13.71 18.38 L13.38 20.69 L10.62 20.69 L10.29 18.38 L8.70 17.72 L6.83 19.12 L4.88 17.17 L6.28 15.30 L5.62 13.71 L3.31 13.38 L3.31 10.62 L5.62 10.29 L6.28 8.70 L4.88 6.83 L6.83 4.88 L8.70 6.28z" /><circle cx="12" cy="12" r="3" /></>,
  docs: <><path d="M5 18.5V5.5A2 2 0 0 1 7 3.5h12v13H7a2 2 0 0 0-2 2 2 2 0 0 0 2 2h12" /><path d="M9 7.5h6M9 10.5h4" /></>,
  moon: <path d="M20.5 13.6A8.5 8.5 0 1 1 10.4 3.5a6.6 6.6 0 0 0 10.1 10.1z" />,
  sun: <><circle cx="12" cy="12" r="3.6" /><path d="M12 2.8v2.2M12 19v2.2M2.8 12h2.2M19 12h2.2M5.5 5.5l1.55 1.55M16.95 16.95l1.55 1.55M5.5 18.5l1.55-1.55M16.95 7.05l1.55-1.55" /></>,
  organizations: <><rect x="9" y="3.5" width="6" height="5" rx="1.2" /><rect x="3.5" y="15.5" width="6" height="5" rx="1.2" /><rect x="14.5" y="15.5" width="6" height="5" rx="1.2" /><path d="M12 8.5V12M6.5 15.5V12h11v3.5" /></>,
  users: <><circle cx="9" cy="8.5" r="3.2" /><path d="M3.5 19.5c.4-3.3 2.6-5 5.5-5s5.1 1.7 5.5 5" /><circle cx="17" cy="9.5" r="2.4" /><path d="M16 14.6c2.6-.2 4.2 1.3 4.5 4.4" /></>,
  apps: <><rect x="4" y="4" width="7" height="7" rx="1.6" /><rect x="13" y="4" width="7" height="7" rx="1.6" /><rect x="4" y="13" width="7" height="7" rx="1.6" /><path d="M16.5 13v7M13 16.5h7" /></>,
  mytokens: <><circle cx="8" cy="15.5" r="4.5" /><path d="m11.3 12.3 8.2-8.2M16 7.6l2.8 2.8" /></>,
  mine: <><circle cx="12" cy="8.5" r="3.6" /><path d="M4.5 20c.5-4 3.4-6 7.5-6s7 2 7.5 6" /></>,
  memories: <><path d="M12 4.5c-4.4 0-8 2.9-8 6.5 0 1.8.9 3.4 2.4 4.6L5.5 20l4-1.7c.8.2 1.6.2 2.5.2 4.4 0 8-2.9 8-6.5S16.4 4.5 12 4.5z" /><path d="M8.5 11h7M8.5 14h4" /></>,
  runtime: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
};

export function RailIcon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg className="rail-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ART[name]}
    </svg>
  );
}

export function RailGradient() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <linearGradient id="rail-gradient" gradientUnits="userSpaceOnUse" x1="3" y1="21" x2="21" y2="3">
        <stop offset="0" style={{ stopColor: 'var(--pi-from)' }} /><stop offset="0.5" style={{ stopColor: 'var(--pi-mid)' }} />
        <stop offset="1" style={{ stopColor: 'var(--pi-to)' }} />
      </linearGradient>
    </svg>
  );
}
