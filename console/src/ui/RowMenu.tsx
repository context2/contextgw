// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A row's actions as small icon buttons, shown when the row is hovered or focused, each named by its tooltip.
import { ActionIcon, Tooltip } from '@mantine/core';
import type { ReactNode } from 'react';

interface RowAction { key: string; label: string; icon: ReactNode; danger?: boolean; disabled?: boolean; onClick: () => void }

export function RowMenu({ actions, label }: { actions: RowAction[]; label: string }) {
  return (
    <span className="row-actions" role="presentation" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {actions.map((a) => (
        <Tooltip key={a.key} label={a.label}>
          <ActionIcon aria-label={`${a.label}: ${label}`} disabled={a.disabled} onClick={a.onClick}
            className={a.danger ? 'row-action-danger' : undefined}>
            {a.icon}
          </ActionIcon>
        </Tooltip>
      ))}
    </span>
  );
}
