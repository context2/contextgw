// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A person's first screen until they have an organization: name it, create it, then the Overview opens.
import { NameAvatar } from '../ui/NameAvatar';
import { Alert, Button, Group, TextInput } from '../ui/kit';
import { type FormEvent, useState } from 'react';
import { consoleCall, session } from '../api';
import { useTitle } from '../ui';
import { Screen } from '../ui/Screen';
import { AccountMenu } from '../ui/Shell';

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
    <Screen wide end={<AccountMenu compact />}
      mark={<NameAvatar kind="org" name={trimmed || who || 'Organization'} size={48} />}
      title={who ? `Welcome, ${who}` : 'Welcome'} text="Create your organization to get started.">
      <form className="screen-form" onSubmit={(e) => void save(e)} noValidate aria-busy={busy}>
        {error && <Alert color="red" variant="light" role="alert">{error}</Alert>}
        <div className="w-full [&>*]:w-full [&_input]:w-full">
          <TextInput label="Organization name" value={name} maxLength={80} required
            placeholder="Acme Research" autoFocus disabled={busy} error={!trimmed && error ? ' ' : undefined}
            onChange={(e) => { setName(e.currentTarget.value); setError(''); }} />
        </div>
        <Group justify="center"><Button type="submit" size="sm" loading={busy} disabled={!trimmed}>Create Organization</Button></Group>
      </form>
    </Screen>
  );
}
