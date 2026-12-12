// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Skeleton } from '@mantine/core';
import { useApi } from '../../api';
import { ErrorBlock } from '../../ui';

export function History({ agent }: { agent: string }) {
  const view = useApi<{ days: { day: string; requests: number; refused: number }[] }>(`/admin/console/agents/${encodeURIComponent(agent)}/history`);
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!view.data) return <Skeleton height={120} />;
  const peak = Math.max(1, ...view.data.days.map((d) => d.requests));
  return (
    <div className="history" role="img" aria-label={view.data.days.map((d) => `${d.day}: ${d.requests} requests, ${d.refused} refused`).join('; ')}>
      {view.data.days.map((d) => (
        <div key={d.day} className="history-day">
          <span className="tabular history-count">{d.requests.toLocaleString()}</span>
          <i style={{ height: `${(d.requests / peak) * 100}%` }}><u style={{ height: d.requests ? `${(d.refused / d.requests) * 100}%` : 0 }} /></i>
          <span className="history-label">{new Date(`${d.day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</span>
        </div>
      ))}
    </div>
  );
}

// What the agent may do and the spaces it can use. Permissions and groups ride on its token, so saving them reissues it (an identity provider agent changes at once); a space can also be granted to it by name, which needs no new token.
