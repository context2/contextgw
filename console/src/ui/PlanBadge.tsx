// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge } from '@mantine/core';

// The plan's name as a badge with a tint, a border and a foreground that read in both themes
export function PlanBadge({ name, className }: { name: string; className?: string }) {
  return <Badge component="span" variant="light" color="blue" className={className ? `plan-badge ${className}` : 'plan-badge'}>{name}</Badge>;
}
