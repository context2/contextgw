// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The icon each kind of empty list shows in Kumo's Empty.
import type { Icon } from '@phosphor-icons/react';
import {
  AppWindowIcon, ClipboardTextIcon, ClockIcon, DatabaseIcon, FolderSimpleIcon, KeyIcon, LightningIcon, MagnifyingGlassIcon, PulseIcon,
  RobotIcon, TrayIcon, UsersIcon,
} from '@phosphor-icons/react';

const SCENES: Record<string, Icon> = {
  spaces: TrayIcon, skills: LightningIcon, agents: RobotIcon, traces: PulseIcon, search: MagnifyingGlassIcon, noMatches: MagnifyingGlassIcon,
  people: UsersIcon, keys: KeyIcon, audit: ClipboardTextIcon, files: FolderSimpleIcon, data: DatabaseIcon, apps: AppWindowIcon, history: ClockIcon,
  other: TrayIcon,
};

/** The icon of an empty list; `art` names what is empty, anything else is generic. */
export function EmptyIcon({ art = 'other', size = 32 }: { art?: string; size?: number }) {
  const Glyph: Icon = SCENES[art] ?? SCENES.other;
  return <Glyph size={size} weight="regular" />;
}
