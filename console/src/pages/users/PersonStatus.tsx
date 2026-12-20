// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge } from '@mantine/core';
import type { Status } from './types';

const SHOWN: Record<Exclude<Status, 'active'>, { label: string; color: string }> = {
  pending: { label: 'Pending approval', color: 'yellow' },
  disabled: { label: 'Disabled', color: 'red' },
};

// Only a person who needs attention gets a badge: an active person is the ordinary case
export function PersonStatus({ status }: { status: Status }) {
  if (status === 'active') return null;
  const { label, color } = SHOWN[status];
  return <Badge color={color} variant="light">{label}</Badge>;
}
