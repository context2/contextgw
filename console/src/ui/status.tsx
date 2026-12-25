// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Group, Text } from './kit';
import { Chip } from '@wso2/oxygen-ui';
import type { ReactNode } from 'react';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

const CHIP = { success: 'success', warning: 'warning', danger: 'error', neutral: 'default' } as const;

/** A status word in sentence case, as the console writes statuses; OK stays an acronym. */
const statusText = (v: ReactNode) => (typeof v === 'string' && v.toUpperCase() !== 'OK' ? v.charAt(0).toUpperCase() + v.slice(1).toLowerCase() : v);

// A status as a chip
export function StatusBadge({ tone, children: raw }: { tone: Tone; upper?: boolean; children: ReactNode }) {
  const children = statusText(raw);
  return (
    <Chip className="status" size="small" variant={tone === 'neutral' ? 'filled' : 'outlined'} color={CHIP[tone]} label={children}
      sx={tone === 'neutral' ? undefined : { bgcolor: `rgb(var(--oxygen-palette-${CHIP[tone]}-mainChannel) / 0.1)`, borderColor: `rgb(var(--oxygen-palette-${CHIP[tone]}-mainChannel) / 0.35)` }} />
  );
}

// What a token may do; none chosen means search, read and write, and cx:* means everything
export const PERMISSIONS = [
  { value: 'cx:search', label: 'Search' }, { value: 'cx:read', label: 'Read' }, { value: 'cx:write', label: 'Write' },
  { value: 'cx:spaces', label: 'Create spaces' }, { value: 'cx:*', label: 'All (*)' },
];
const LABELS: Record<string, string> = { ...Object.fromEntries(PERMISSIONS.map((p) => [p.value, p.label])), 'cx:admin': 'Admin' };
const DEFAULT_PERMISSIONS = ['cx:search', 'cx:read', 'cx:write'];

export function Permissions({ value, unknown = 'Unknown' }: { value: string[] | null | undefined; unknown?: string }) {
  if (!value) return <Text size="sm" c="dimmed" component="span">{unknown}</Text>;
  const shown = value.length ? value : DEFAULT_PERMISSIONS;
  return <Group gap={4} component="span" wrap="wrap">{shown.map((p) => <Badge key={p} color="gray" variant="light">{LABELS[p] ?? p}</Badge>)}</Group>;
}
