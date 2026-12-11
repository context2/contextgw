// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Badge, Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className="status"><i className={`dot tone-${tone}`} aria-hidden="true" />{children}</span>;
}

// Marks an agent the console created at the identity provider, by the provider's name, beside its name wherever it is listed
export function IdpBadge({ name }: { name?: string | null }) {
  return <Badge color="gray" variant="light" title="Created at your identity provider" style={{ flexShrink: 0 }}>{name || 'Identity Provider'}</Badge>;
}

// What a token may do; none chosen means search, read and write, and cx:* means everything
export const PERMISSIONS = [
  { value: 'cx:search', label: 'Search' }, { value: 'cx:read', label: 'Read' }, { value: 'cx:write', label: 'Write' },
  { value: 'cx:spaces', label: 'Create spaces' }, { value: 'cx:*', label: 'All (*)' },
];
const LABELS: Record<string, string> = { ...Object.fromEntries(PERMISSIONS.map((p) => [p.value, p.label])), 'cx:admin': 'Admin' };
export const DEFAULT_PERMISSIONS = ['cx:search', 'cx:read', 'cx:write'];

export function Permissions({ value, unknown = 'Unknown' }: { value: string[] | null | undefined; unknown?: string }) {
  if (!value) return <Text size="sm" c="dimmed" component="span">{unknown}</Text>;
  const shown = value.length ? value : DEFAULT_PERMISSIONS;
  return <Group gap={4} component="span" wrap="wrap">{shown.map((p) => <Badge key={p} color="gray" variant="light">{LABELS[p] ?? p}</Badge>)}</Group>;
}
