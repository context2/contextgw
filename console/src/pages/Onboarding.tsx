// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A person's first screen until they have an organization: step one names and creates it, then the Overview opens.
import { NameAvatar } from '../ui/NameAvatar';
import { Alert, Button, Group, Stack, Text, TextInput, Title } from '../ui/kit';
import { type FormEvent, useState } from 'react';
import { consoleCall, session } from '../api';
import { useTitle } from '../ui';
import { Logo } from '../ui/Logo';
import { AccountMenu, ThemeToggle } from '../ui/Shell';

const firstName = () => {
  const claims = session.claims();
  return (claims.name ?? '').trim().split(/\s+/)[0] || (claims.email ?? '').split('@')[0];
};

export default function Onboarding({ onDone }: { onDone: (page: string) => void }) {
  useTitle('Welcome');
  const [name, setName] = useState('');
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
      setError((err as Error).message || 'Could not create it. Try again.');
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
              <Text size="xs" c="dimmed" fw={600} tt="uppercase">Step 1</Text>
              <Title order={1} fz={24} fw={600} lts={-0.3} mt={4}>Create your first organization</Title>
              <Text size="sm" c="dimmed" mt={6}>{who ? `Welcome, ${who}. ` : ''}Your spaces, agents and members live in it.</Text>
            </div>
            {error && <Alert color="red" variant="light" role="alert">{error}</Alert>}
            <Group gap="md" wrap="nowrap" align="flex-end">
              <NameAvatar kind="org" name={trimmed || who || 'Organization'} size={40} />
              <TextInput label="Organization name" value={name} maxLength={80} required style={{ flex: 1 }}
                placeholder="Acme Research" data-autofocus autoFocus disabled={busy} error={!trimmed && error ? ' ' : undefined}
                onChange={(e) => { setName(e.currentTarget.value); setError(''); }} />
            </Group>
            <Button type="submit" fullWidth loading={busy} disabled={!trimmed}>Create organization</Button>
          </Stack>
        </form>
      </main>
    </div>
  );
}
