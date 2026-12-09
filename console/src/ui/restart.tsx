// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Group, Loader, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import { api } from '../api';
import { RefreshCw } from '../icons';
import { Dialog } from '../ui';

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
    notifications.show({ color: 'red', title: 'Gateway did not come back', message: 'Check its logs.' });
  };
  return (
    <>
      <Alert color="yellow" variant="light">
        <Group justify="space-between" gap="sm">
          <Text size="sm" style={{ flex: 1, minWidth: 240 }}>{children}</Text>
          <Button size="xs" variant="default" leftSection={<RefreshCw size={13} />} onClick={() => setState('ask')}>Restart</Button>
        </Group>
      </Alert>
      <Dialog opened={state !== null} onClose={() => state === 'ask' && setState(null)} busy={state === 'waiting'} icon={<RefreshCw size={22} />}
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

export function SaveBar({ dirty, saving, ready = true, onSave, onDiscard }: {
  dirty: boolean; saving: boolean; ready?: boolean; onSave: () => void; onDiscard: () => void;
}) {
  if (!dirty) return null;
  return (
    <div className="savebar-float" role="status">
      <Text size="sm">Unsaved changes</Text>
      <Group gap={8}>
        <Button size="xs" variant="subtle" color="gray" disabled={saving} onClick={onDiscard}>Discard</Button>
        <Button size="xs" loading={saving} disabled={!ready} onClick={onSave}>Save</Button>
      </Group>
    </div>
  );
}
