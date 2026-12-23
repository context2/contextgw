// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A new owner's first screen: a welcome, the organization's name, then the Overview with its checklist.
import { Alert, Button, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { type FormEvent, useState } from 'react';
import { type Tenant, consoleCall, session } from '../api';
import { useTitle } from '../ui';
import { IdChip } from '../ui/IdChip';
import { Logo } from '../ui/Logo';
import { Orb } from '../ui/Orb';
import { AccountMenu, ThemeToggle } from '../ui/Shell';

const firstName = () => {
  const claims = session.claims();
  return (claims.name ?? '').trim().split(/\s+/)[0] || (claims.email ?? '').split('@')[0];
};

export default function Onboarding({ tenant, onDone }: { tenant: Tenant; onDone: (page: string) => void }) {
  useTitle('Welcome');
  const [name, setName] = useState(tenant.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const who = firstName();
  const trimmed = name.trim();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed) { setError('Give your organization a name.'); return; }
    setBusy(true);
    setError('');
    try {
      await consoleCall('onboarding', { name: trimmed, done: true });
      await session.load();
      onDone('overview');
    } catch (err) {
      setError((err as Error).message || 'Could not save. Try again.');
      setBusy(false);
    }
  };

  return (
    <div className="signin">
      <header className="signin-top">
        <Logo size={24} />
        <Group gap={8}><ThemeToggle /><AccountMenu compact /></Group>
      </header>
      <main className="signin-main">
        <form className="signin-form" onSubmit={(e) => void save(e)} noValidate aria-busy={busy}>
          <Stack gap="lg">
            <div>
              <Title order={1} fz={24} fw={600} lts={-0.3}>{who ? `Welcome, ${who}` : 'Welcome'}</Title>
              <Text size="sm" c="dimmed" mt={6}>Name your organization to get started.</Text>
            </div>
            {error && <Alert color="red" variant="light" role="alert">{error}</Alert>}
            <Group gap="md" wrap="nowrap" align="flex-end">
              <Orb name={trimmed || tenant.name} size={40} />
              <TextInput label="Organization name" value={name} maxLength={80} required style={{ flex: 1 }}
                data-autofocus autoFocus disabled={busy} error={!trimmed && error ? ' ' : undefined}
                onChange={(e) => { setName(e.currentTarget.value); setError(''); }} />
            </Group>
            <Group gap={8}>
              <Text size="xs" c="dimmed">Handle</Text>
              <IdChip value={tenant.org_id} label="handle" />
            </Group>
            <Button type="submit" fullWidth loading={busy} disabled={!trimmed}>Continue</Button>
          </Stack>
        </form>
      </main>
    </div>
  );
}
