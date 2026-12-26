// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A page's headline figures as one Kumo section of label and value rows; a figure that leads somewhere is a link.
import type { ReactNode } from 'react';
import { Section } from '../ui';
import { Anchor } from './kit';

interface SummaryItem {
  label: string; info: string; value: ReactNode; extra?: ReactNode; badge?: ReactNode; onClick?: () => void; icon?: ReactNode; caption?: ReactNode;
  warn?: boolean;
}

/** The one summary every page uses: the figures as label and value rows in one section. */
export function SummaryCard({ items, title = 'At a Glance', aside }: { items: SummaryItem[]; title?: string; aside?: ReactNode; min?: number; columns?: number }) {
  return (
    <Section title={title} actions={aside}>
      <dl aria-label={title} className="kpi -my-3 grid min-w-0 gap-x-10">
        {items.map((i) => (
          <div key={i.label} className="grid items-center gap-x-6 gap-y-0.5 border-t border-kumo-hairline py-3 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_auto]">
            <dt className="m-0 flex items-center gap-2 text-sm text-kumo-subtle">
              {i.onClick ? <Anchor component="button" onClick={i.onClick} title={i.info}>{i.label}</Anchor> : <span title={i.info}>{i.label}</span>}
              {i.badge}
            </dt>
            <dd className="kpi-value m-0 min-w-0 text-sm tabular-nums text-kumo-default [overflow-wrap:anywhere] sm:text-right">
              {i.value}{i.extra}{i.caption && <span className="ml-2 text-xs text-kumo-subtle">{i.caption}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}
