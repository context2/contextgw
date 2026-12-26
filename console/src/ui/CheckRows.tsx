// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Ordered check rows, as the Guardrails pages draw a chain: a step, an icon, the title and line, and what it is; and a stage title.
import type { ReactNode } from 'react';

/** An ordered list of checks, one row each, with a hairline between rows; flush in its section. */
export function CheckList({ children, label, ordered = true }: { children: ReactNode; label: string; ordered?: boolean }) {
  const Tag = ordered ? 'ol' : 'ul';
  return (
    <Tag aria-label={label} className="m-0 list-none p-0 [&>li+li]:border-t [&>li+li]:border-kumo-hairline [&>li:first-of-type]:pt-1 [&>li:last-of-type]:pb-0">
      {children}
    </Tag>
  );
}

/** One check in a CheckList: its step, an icon, the title with its line, and what it is (a chip, a switch, actions). */
export function CheckRow({ step, icon, title, chip, description, end, children, dim, rowProps }: {
  step?: number | string; icon?: ReactNode; title: ReactNode; chip?: ReactNode; description?: ReactNode; end?: ReactNode;
  children?: ReactNode; dim?: boolean; rowProps?: Record<string, unknown>;
}) {
  return (
    <li className="check-row py-4" {...rowProps}>
      <div className="flex items-start gap-4">
        {step !== undefined && (
          <span aria-hidden={typeof step === 'string' || undefined} className="grid size-6 flex-none place-items-center rounded-full border border-kumo-hairline text-xs tabular-nums text-kumo-subtle">{step}</span>
        )}
        {icon && <span aria-hidden="true" className={`hidden flex-none sm:flex ${dim ? 'opacity-55' : ''}`}>{icon}</span>}
        <div className="min-w-0 flex-1">
          <div className="flex min-h-6 flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-kumo-default">{title}</span>
            {chip}
          </div>
          {description && <div className="mt-0.5 text-[0.8125rem] leading-snug text-kumo-subtle">{description}</div>}
        </div>
        {end && <div className="-mt-1 flex min-h-6 flex-none items-center gap-0 sm:gap-1">{end}</div>}
      </div>
      {children && <div className="max-w-140" style={{ paddingLeft: (step !== undefined ? 40 : 0) + (icon ? 52 : 0) }}>{children}</div>}
    </li>
  );
}

// A stage's title, led by its place in the order
export function StageTitle({ step, children }: { step: number; children: ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className="font-medium tabular-nums text-kumo-subtle">{step}.</span>{' '}{children}
    </span>
  );
}
