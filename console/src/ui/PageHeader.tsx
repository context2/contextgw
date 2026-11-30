// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { type ReactNode, useContext } from 'react';
import { Navigation, SectionContext } from './context';

export interface Crumb { label: string; to?: [string, string?] }
const href = ([page, id]: [string, string?]) => `#/${page}${id ? `/${encodeURIComponent(id)}` : ''}`;

export function Breadcrumbs({ crumbs }: { crumbs?: Crumb[] }) {
  const section = useContext(SectionContext);
  const go = useContext(Navigation);
  const trail: Crumb[] = [...(section.group ? [{ label: section.group }] : []), ...(crumbs ?? [{ label: section.label }])];
  return (
    <nav className="cx-crumbs" aria-label="Breadcrumb">
      <ol>
        {trail.map((c, i) => (
          <li key={i} aria-current={i === trail.length - 1 ? 'page' : undefined}>
            {c.to ? <a href={href(c.to)} onClick={(e) => { e.preventDefault(); go(...c.to!); }}>{c.label}</a> : c.label}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function PageHeader(props: {
  title: string; description?: string; icon?: ReactNode; crumbs?: Crumb[]; actions?: ReactNode; tabs?: ReactNode;
}) {
  return (
    <header className={`cx-page-header${props.tabs ? ' cx-has-tabs' : ''}`}>
      <div className="cx-inner">
        <Breadcrumbs crumbs={props.crumbs} />
        <div className="cx-title-row">
          {props.icon}
          <div style={{ flex: 1, minWidth: 240 }}>
            <h1 className="cx-title">{props.title}</h1>
            {props.description && <p className="cx-subtitle">{props.description}</p>}
          </div>
          {props.actions && <div className="cx-actions">{props.actions}</div>}
        </div>
        {props.tabs && <div className="cx-page-tabs">{props.tabs}</div>}
      </div>
    </header>
  );
}
