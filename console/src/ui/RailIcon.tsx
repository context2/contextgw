// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The rail's and header's icons, in the fill weight, one for each page.
import type { IconType as Icon } from 'react-icons';
import {
  PiAppWindowFill as AppWindow, PiBrainFill as Brain, PiBuildingsFill as Buildings, PiChartLineUpFill as ChartLineUp,
  PiClipboardTextFill as ClipboardText, PiCpuFill as Cpu, PiDatabaseFill as Database, PiGaugeFill as Gauge,
  PiLightningFill as Lightning, PiShieldWarningFill as ShieldWarning, PiMagnifyingGlassFill as MagnifyingGlass,
  PiPlugsConnectedFill as PlugsConnected, PiPulseFill as Pulse, PiRobotFill as Robot, PiShieldCheckFill as ShieldCheck,
  PiSlidersHorizontalFill as SlidersHorizontal, PiSquaresFourFill as SquaresFour, PiStorefrontFill as Storefront,
  PiTreeStructureFill as TreeStructure, PiUserFill as User, PiUserCircleFill as UserCircle, PiUsersFill as Users,
  PiUsersThreeFill as UsersThree,
} from 'react-icons/pi';

// A page id to the icon that stands for it
const ART: Record<string, Icon> = {
  overview: SquaresFour, spaces: Database, skills: Lightning, graph: TreeStructure, connect: PlugsConnected, agents: Robot, search: MagnifyingGlass,
  guardrails: ShieldCheck, 'skill-security': ShieldWarning, limits: Gauge, access: UserCircle, audit: ClipboardText, traces: Pulse, quality: ChartLineUp,
  marketplace: Storefront, models: Cpu, account: UserCircle, users: Users, groups: UsersThree, apps: AppWindow, orgs: Buildings, mine: User,
  memories: Brain, intelligence: Brain, runtime: SlidersHorizontal,
};

export function RailIcon({ name, size = 20 }: { name: string; size?: number }) {
  const Glyph = ART[name] ?? SquaresFour;
  return <Glyph className="rail-icon" size={size} aria-hidden="true" />;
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
