// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Text } from '@mantine/core';
import { useState } from 'react';
import { api, session } from '../api';
import { KeyRound } from '../icons';
import { CodeBlock, Dialog, notify } from '../ui';
import { LifetimeField } from './LifetimeField';
import { DEFAULT_LIFETIME, MAX_HOURS } from './lifetimes';

export interface Renewable { id: string; subject: string; source?: 'idp' }
interface Made { token: string; id: string; subject: string; expires_in: number }

// Renewing a token: pick how long the new one lasts, then copy it once; the console's own token signs it in again
export function useRenewToken(onRenewed: () => void) {
  const [renewing, setRenewing] = useState<Renewable | null>(null);
  const [hours, setHours] = useState(DEFAULT_LIFETIME);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);

  const renew = async (t: Renewable) => {
    setBusy(true);
    const fresh = await notify(api<Made>(`/admin/console/tokens/${t.id}/renew`, 'POST', { ttl_hours: Number(hours) }),
      `Renewed the token for ${t.subject}`);
    setBusy(false);
    setRenewing(null);
    if (!fresh) return;
    setMade(fresh);
    if (t.id === session.claims().jti) await session.signIn(fresh.token);
    onRenewed();
  };

  const dialogs = (
    <>
      <Dialog opened={!!renewing} onClose={() => setRenewing(null)} busy={busy} icon={<KeyRound size={22} />}
        title={`Renew token for ${renewing?.subject ?? ''}`} subtitle="A new token replaces this one"
        footer={(
          <>
            <Button variant="default" disabled={busy} onClick={() => setRenewing(null)}>Cancel</Button>
            <Button loading={busy} disabled={Number(hours) > MAX_HOURS} onClick={() => renewing && renew(renewing)}>Renew</Button>
          </>
        )}>
        {renewing?.source === 'idp' ? (
          <Text size="sm" c="dimmed">
            The agent gets a new secret at your identity provider and a new token from it, with the same groups and limits. Earlier tokens stop working.
            The provider sets the expiry.
          </Text>
        ) : (
          <>
            <Text size="sm" c="dimmed">A new token with the same agent, user, groups and limits is issued, and this one is revoked.</Text>
            <LifetimeField label="Expires after" value={hours} onChange={setHours} />
          </>
        )}
      </Dialog>

      <Dialog opened={!!made} onClose={() => setMade(null)} size="lg" icon={<KeyRound size={22} />} title="Copy the new token"
        subtitle={made?.subject} footer={<Button onClick={() => setMade(null)}>Done</Button>}>
        <Alert color="yellow" variant="light">Shown only once. The old token no longer works.</Alert>
        {made && <CodeBlock code={made.token} style={{ wordBreak: 'break-all' }} />}
      </Dialog>
    </>
  );
  return { open: (t: Renewable) => { setHours(DEFAULT_LIFETIME); setRenewing(t); }, dialogs };
}
