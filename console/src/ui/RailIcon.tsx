// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The sidebar's and the menus' icons: Phosphor regular, one per page, as Kumo draws its icons.
import type { Icon } from '@phosphor-icons/react';
import {
  BrainIcon, BuildingsIcon, ChartLineUpIcon, ClipboardTextIcon, CpuIcon, DatabaseIcon, GaugeIcon, IdentificationCardIcon, LightningIcon, MagnifyingGlassIcon,
  PlugsConnectedIcon, PulseIcon, RobotIcon, ShieldCheckIcon, ShieldWarningIcon, SlidersHorizontalIcon, SquaresFourIcon, StorefrontIcon,
  TreeStructureIcon, UserCircleIcon, UserIcon, UsersIcon, UsersThreeIcon,
} from '@phosphor-icons/react';

// A page id to the icon that stands for it
const ART: Record<string, Icon> = {
  overview: SquaresFourIcon, spaces: DatabaseIcon, skills: LightningIcon, graph: TreeStructureIcon, connect: PlugsConnectedIcon, agents: RobotIcon,
  search: MagnifyingGlassIcon, guardrails: ShieldCheckIcon, 'skill-security': ShieldWarningIcon, limits: GaugeIcon, access: UserCircleIcon,
  audit: ClipboardTextIcon, traces: PulseIcon, quality: ChartLineUpIcon, marketplace: StorefrontIcon, models: CpuIcon, account: UserCircleIcon,
  users: UsersIcon, groups: UsersThreeIcon, orgs: BuildingsIcon, mine: UserIcon, memories: BrainIcon, intelligence: BrainIcon,
  runtime: SlidersHorizontalIcon, profiles: IdentificationCardIcon,
};

export function RailIcon({ name, size = 20 }: { name: string; size?: number }) {
  const Glyph = ART[name] ?? SquaresFourIcon;
  return <Glyph className="rail-icon" size={size} weight="regular" aria-hidden="true" focusable="false" />;
}

const SIZED = new Map<string, Icon>();
/** The icon as a component at the sidebar's size, the form Kumo's menu buttons take. */
export const railGlyph = (name: string): Icon => {
  let made = SIZED.get(name);
  if (!made) {
    const Glyph = ART[name] ?? SquaresFourIcon;
    made = (() => <Glyph className="size-[18px] shrink-0" size={18} weight="regular" aria-hidden="true" />) as unknown as Icon;
    SIZED.set(name, made);
  }
  return made;
};

// The gradient the dependency map paints its lines with
export function RailGradient() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <linearGradient id="rail-gradient" x1="0" y1="1" x2="1" y2="0">
        <stop offset="0" style={{ stopColor: 'var(--color-kumo-brand)' }} /><stop offset="1" style={{ stopColor: 'var(--color-kumo-brand)' }} />
      </linearGradient>
    </svg>
  );
}
