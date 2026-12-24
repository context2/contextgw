// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The rail's and header's icons: Phosphor, in the fill weight, for pages and sections and the theme toggle.
import type { Icon } from '@phosphor-icons/react';
import {
  AppWindow, Brain, Buildings, ChartLineUp, ClipboardText, Cpu, Database, Eye, Faders, Folders, Gear, HardDrives, Link, LockKey,
  Gauge, Lightning, ShieldWarning, MagnifyingGlass, Moon, PlugsConnected, Pulse, Robot, ShieldCheck, SlidersHorizontal, SquaresFour, Storefront, Sun,
  TreeStructure, User, UserCircle, Users, UsersThree,
} from '@phosphor-icons/react';

// A page or section id to the icon that stands for it
const ART: Record<string, Icon> = {
  overview: SquaresFour, spaces: Database, skills: Lightning, graph: TreeStructure, connect: PlugsConnected, agents: Robot, search: MagnifyingGlass,
  guardrails: ShieldCheck, 'skill-security': ShieldWarning, limits: Gauge, access: UserCircle, audit: ClipboardText, traces: Pulse, quality: ChartLineUp,
  marketplace: Storefront, models: Cpu, settings: Gear, account: UserCircle, users: Users, groups: UsersThree, apps: AppWindow, orgs: Buildings, mine: User,
  memories: Brain, runtime: SlidersHorizontal, 'section-knowledge': Folders, 'section-agents': Link, 'section-security': LockKey, 'section-controls': Faders,
  'section-observe': Eye, 'section-system': HardDrives,
};

export function RailIcon({ name, size = 20 }: { name: string; size?: number }) {
  const Glyph = name === 'moon' ? Moon : name === 'sun' ? Sun : ART[name] ?? SquaresFour;
  return <Glyph className="rail-icon" size={size} weight="fill" aria-hidden="true" />;
}

// The gradient other drawings in the console (the dependency map) paint their lines with
export function RailGradient() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <linearGradient id="rail-gradient" x1="0" y1="1" x2="1" y2="0">
        <stop offset="0" style={{ stopColor: 'var(--pi-from)' }} /><stop offset="0.5" style={{ stopColor: 'var(--pi-mid)' }} />
        <stop offset="1" style={{ stopColor: 'var(--pi-to)' }} />
      </linearGradient>
    </svg>
  );
}
