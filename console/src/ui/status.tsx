// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral';

export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`cx-badge cx-tone-${tone}`}><i aria-hidden="true" />{children}</span>;
}
