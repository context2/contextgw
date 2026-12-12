// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Group, Skeleton, Text } from '@mantine/core';
import { RefreshCw } from '../../icons';
import { useState } from 'react';
import { api, session, useApi } from '../../api';
import { Confirm, type ConfirmState, ErrorBlock, notify, relativeTime } from '../../ui';
import { IdpBadge, Permissions, StatusBadge } from '../../ui/status';
import { neverExpires } from '../../ui/lifetimes';
import { useRenewToken } from '../../ui/RenewToken';

interface AgentToken { id: string; subject: string; groups: string[]; scopes?: string[]; issued_at: number; expires_at: number | null; status: string; source?: 'idp' }

// The agent's working tokens, each renewable or revocable here as on the Tokens page
export function AgentTokens({ agent, onRevoked }: { agent: string; onRevoked: () => void }) {
  const view = useApi<{ managed: boolean; tokens: AgentToken[] }>('/admin/console/tokens');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const self = session.claims().jti ?? null;
  const renewal = useRenewToken(() => { view.reload(); onRevoked(); });
  const mine = (view.data?.tokens ?? []).filter((t) => t.subject === agent && t.status === 'active');
  const revoke = (t: AgentToken) => setConfirm({
    title: 'Revoke token?', label: 'Revoke', danger: true,
    body: `${agent} can no longer call the gateway with it. This cannot be undone.${t.id === self ? ' This console uses it, so you will be signed out.' : ''}`,
    run: async () => {
      const done = await notify(api(`/admin/console/tokens/${t.id}/revoke`, 'POST'), `Revoked a token for ${agent}`);
      if (done && t.id === self) session.signOut();
      else { view.reload(); onRevoked(); }
    },
  });
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!view.data) return <Skeleton height={80} />;
  if (!view.data.managed) return <p className="side-quiet">Its tokens come from your identity provider; revoke them there.</p>;
  if (!mine.length) return <p className="side-quiet">No working token was issued here for {agent}. Issue one on the Connect page.</p>;
  return (
    <>
      <ul className="side-list">
        {mine.map((t) => (
          <li key={t.id} style={{ flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <Group gap={6} mb={4}>
                <Permissions value={t.scopes ?? []} />{t.source === 'idp' && <IdpBadge />}
                {t.expires_at && !neverExpires(t) && t.expires_at * 1000 - Date.now() < 86_400_000 && <StatusBadge tone="warning">Expires soon</StatusBadge>}
              </Group>
              <Text size="xs" c="dimmed">
                {[`Issued ${relativeTime(new Date(t.issued_at * 1000).toISOString())}`,
                  neverExpires(t) ? 'Never expires' : t.expires_at ? `Expires ${relativeTime(new Date(t.expires_at * 1000).toISOString())}` : 'Expiry set by your provider',
                  t.groups.length ? `Groups ${t.groups.join(', ')}` : 'No groups'].join(' · ')}
              </Text>
            </div>
            <Group gap={6} wrap="nowrap">
              <Button size="sm" variant="default" leftSection={<RefreshCw size={12} />} onClick={() => renewal.open(t)}>Renew</Button>
              <Button size="sm" variant="default" className="btn-danger" onClick={() => revoke(t)}>Revoke</Button>
            </Group>
          </li>
        ))}
      </ul>
      {renewal.dialogs}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

// One limit: no limit, its own, or the gateway's default when one is set; `value` is its own (null: the default)
