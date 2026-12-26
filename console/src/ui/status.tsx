// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Group, Text } from './kit';
import type { ReactNode } from 'react';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

const COLOR = { success: 'green', warning: 'yellow', danger: 'red', neutral: 'gray' } as const;

// A status as Kumo's Badge in its semantic variant, in capitals per word
export function StatusBadge({ tone, children }: { tone: Tone; upper?: boolean; children: ReactNode }) {
  return <Badge color={COLOR[tone]}>{children}</Badge>;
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
