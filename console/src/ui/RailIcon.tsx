// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The rail's and header's icons, from Phosphor, in the text color; the CSS gives the current item <RailGradient />.
import type { Icon } from '@phosphor-icons/react';
import {
  AppWindow, Books, Brain, Buildings, ClipboardText, Cube, Gauge, GearSix, Graph, Key, Moon, PlugsConnected, Robot, ShieldCheck, SlidersHorizontal,
  SquaresFour, Storefront, Sun, TerminalWindow, TreeStructure, UserCircle, UsersThree, BookOpenText,
} from '@phosphor-icons/react';

const ART: Record<string, Icon> = {
  overview: SquaresFour, spaces: Books, graph: Graph, connect: PlugsConnected, agents: Robot, search: TerminalWindow, guardrails: ShieldCheck,
  access: Key, audit: ClipboardText, traces: TreeStructure, quality: Gauge, marketplace: Storefront, models: Cube, settings: GearSix,
  docs: BookOpenText, moon: Moon, sun: Sun, organizations: Buildings, users: UsersThree, apps: AppWindow, mine: UserCircle, memories: Brain,
  runtime: SlidersHorizontal,
};

export function RailIcon({ name, size = 20 }: { name: string; size?: number }) {
  const Glyph = ART[name] ?? SquaresFour;
  return <Glyph className="rail-icon" size={size} weight="regular" aria-hidden="true" />;
}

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
