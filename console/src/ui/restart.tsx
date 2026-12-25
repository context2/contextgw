// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Group, Loader, Text } from './kit';
import { useState } from 'react';
import { api } from '../api';
import { RefreshCw } from '../icons';
import { Dialog, toast } from '../ui';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function RestartBanner({ children, seconds = 120 }: { children: React.ReactNode; seconds?: number }) {
  const [state, setState] = useState<'ask' | 'waiting' | null>(null);
  const restart = async () => {
    setState('waiting');
    await api('/admin/console/restart', 'POST').catch(() => undefined);
    await wait(1500);
    for (let i = 0; i < seconds; i++) {
      if (await fetch('/cx/v1/health').then((r) => r.ok).catch(() => false)) {
        window.location.reload();
        return;
      }
      await wait(1000);
    }
    setState(null);
    toast('error', 'The gateway did not come back. Check its logs.');
  };
  return (
    <>
      <Alert color="yellow" variant="light">
        <Group justify="space-between" gap="sm">
          <Text size="sm" style={{ flex: 1, minWidth: 240 }}>{children}</Text>
          <Button variant="default" leftSection={<RefreshCw size={13} />} onClick={() => setState('ask')}>Restart</Button>
        </Group>
      </Alert>
      <Dialog opened={state !== null} onClose={() => state === 'ask' && setState(null)} busy={state === 'waiting'}
        title={state === 'waiting' ? 'Restarting' : 'Restart the gateway?'}
        subtitle={state === 'waiting' ? 'Waiting for it to come back' : 'Agents get errors for a few seconds'}
        footer={state === 'waiting' ? <Loader size="sm" /> : (
          <>
            <Button variant="default" onClick={() => setState(null)}>Cancel</Button>
            <Button onClick={restart}>Restart</Button>
          </>
        )}>
        <Text size="sm" c="dimmed">
          {state === 'waiting' ? 'This page reloads when the gateway answers again.' : 'The gateway stops and starts again. Requests in flight fail.'}
        </Text>
      </Dialog>
    </>
  );
}

