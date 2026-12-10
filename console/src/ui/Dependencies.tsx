// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The services the gateway relies on, in one row: a drawing, the name, a state dot and the latest round trip.
// The gateway checks each every 15 seconds; the details sit in each one's tooltip.
import { Skeleton, Tooltip } from '@mantine/core';
import { type ReactNode, useEffect, useRef } from 'react';
import { useApi } from '../api';

interface Dependency {
  id: string; name: string; kind: string; target: string | null; status: 'ok' | 'slow' | 'down' | 'checking';
  ms: number | null; p95: number | null; error: string | null; slow_ms: number;
}
interface View { interval: number; checked_at: string | null; dependencies: Dependency[] }

// Drawn on the sidebar's 24px grid with the same line, so they read as one family
const dot = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="1" fill="currentColor" stroke="none" />;
const ART: Record<string, ReactNode> = {
  postgres: <><ellipse cx="12" cy="6" rx="7" ry="2.6" /><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6" /><path d="M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6" /></>,
  qdrant: <><path d="M12 3.5 19.5 8v8L12 20.5 4.5 16V8z" /><path d="M12 12 19.2 7.8M12 12v8.3M12 12 4.8 7.8" /><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" /></>,
  valkey: <><rect x="4" y="4.5" width="16" height="6" rx="2" /><rect x="4" y="13.5" width="16" height="6" rx="2" /><path d="M7.5 7.5h3M7.5 16.5h3" />{dot(16.5, 7.5)}{dot(16.5, 16.5)}</>,
  nats: <><circle cx="12" cy="12" r="2" /><path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.4 5.4a9.3 9.3 0 0 0 0 13.2M18.6 5.4a9.3 9.3 0 0 1 0 13.2" /></>,
  blob: <><path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.4 4.6 4.6 0 0 0 7 18.5z" /><path d="M12 11.5v5M9.8 14.3 12 16.5l2.2-2.2" /></>,
  idp: <><path d="M12 3.5 19 6v5.5c0 4.6-2.8 7.6-7 9-4.2-1.4-7-4.4-7-9V6z" /><circle cx="12" cy="10.5" r="2" /><path d="M12 12.5v3.5" /></>,
  llm: <><path d="M12 4c.6 3.9 2.1 5.4 6 6-3.9.6-5.4 2.1-6 6-.6-3.9-2.1-5.4-6-6 3.9-.6 5.4-2.1 6-6z" /><path d="M18.5 15.5c.25 1.6.9 2.25 2.5 2.5-1.6.25-2.25.9-2.5 2.5-.25-1.6-.9-2.25-2.5-2.5 1.6-.25 2.25-.9 2.5-2.5z" /></>,
  marketplace: <><path d="M4.5 10v9a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-9" /><path d="M3 8.5 5 4h14l2 4.5a2.25 2.25 0 0 1-4.5.3 2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0A2.25 2.25 0 0 1 3 8.5z" /><path d="M10 20.5v-5h4v5" /></>,
  docling: <><path d="M6 3.5h8.5L19 8v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1-1.5z" /><path d="M14 3.8V8.5h4.6M8.5 12.5h7M8.5 16h4" /></>,
};
const TONE = { ok: 'success', slow: 'warning', down: 'danger', checking: 'neutral' } as const;
const STATE = { ok: 'Healthy', slow: 'Slow', down: 'Down', checking: 'Checking' } as const;
const ms = (n: number) => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : Math.round(n).toLocaleString());

function detail(d: Dependency) {
  const where = [d.kind, d.target].filter(Boolean).join(' at ');
  if (d.status === 'down') return `${where}. Down: ${d.error ?? 'no answer'}`;
  if (d.status === 'checking') return `${where}. First check under way`;
  const p95 = d.p95 != null ? `, p95 ${ms(d.p95)} ms` : '';
  return d.status === 'slow' ? `${where}. Slow: usually under ${ms(d.slow_ms)} ms${p95}` : `${where}${p95}`;
}

export function Dependencies() {
  const view = useApi<View>('/admin/console/dependencies');
  const refresh = useRef(view.refresh);
  refresh.current = view.refresh;
  useEffect(() => {  // the gateway checks every 15 seconds; read its results as often, quietly
    const every = setInterval(() => refresh.current(), 15000);
    return () => clearInterval(every);
  }, []);
  const list = view.data?.dependencies;
  if (view.error || (list && list.length === 0)) return null;
  const healthy = list?.filter((d) => d.status === 'ok').length ?? 0;
  return (
    <section className="deps" aria-label="Dependencies" aria-busy={!list || undefined}>
      <div className="deps-head">
        <h2>Dependencies</h2>
        {list ? <small>{healthy} of {list.length} healthy</small> : <Skeleton height={8} width={80} radius="xl" />}
      </div>
      <ul className="deps-row">
        {list ? list.map((d) => (
          <Tooltip key={d.id} label={detail(d)} multiline maw={280}>
            <li className="dep" data-status={d.status} tabIndex={0} aria-label={`${d.name}: ${STATE[d.status]}`}>
              <svg className="dep-art" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
                strokeLinejoin="round" aria-hidden="true">{ART[d.id] ?? ART.docling}</svg>
              <span className="dep-name">{d.name}</span>
              <span className={`dep-ms tone-${TONE[d.status]}`}>
                <i className="dot" />{d.status === 'down' ? 'down' : d.ms == null ? '…' : `${ms(d.ms)} ms`}
              </span>
            </li>
          </Tooltip>
        )) : Array.from({ length: 4 }, (_, n) => (
          <li key={n} className="dep">
            <Skeleton height={26} width={26} radius={8} /><Skeleton height={10} width={70} radius="xl" /><Skeleton height={8} width={44} radius="xl" />
          </li>
        ))}
      </ul>
    </section>
  );
}
