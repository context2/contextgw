// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import type { ReactNode } from 'react';

// A plugin's or module's name in a table cell: its icon, the title, and its id under it
export function ModuleName({ icon, title, id, note }: { icon: ReactNode; title: string; id?: string; note?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3 py-1">
      <span aria-hidden="true" className="grid size-9 flex-none place-items-center">{icon}</span>
      <div className="min-w-0">
        <div className="text-sm font-medium text-kumo-default">{title}</div>
        {id && <div className="mono text-xs text-kumo-subtle">{id}</div>}
        {note}
      </div>
    </div>
  );
}
