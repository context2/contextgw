// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Badge } from '@mantine/core';
import type { ReactNode } from 'react';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className="status"><i className={`dot tone-${tone}`} aria-hidden="true" />{children}</span>;
}

// Marks an agent the console created at the identity provider, beside its name wherever it is listed
export function IdpBadge() {
  return <Badge color="gray" style={{ flexShrink: 0 }}>Identity provider</Badge>;
}
