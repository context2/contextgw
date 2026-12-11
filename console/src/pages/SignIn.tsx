// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { AsciiField } from '../ui/Ascii';
import { Alert, Anchor, Button, Divider, PasswordInput, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { session } from '../api';
import { CodeBlock, useTitle } from '../ui';
import { DOCS_URL } from '../ui/context';
import { Logo } from '../ui/Logo';
import { ThemeToggle } from '../ui/Shell';

const COMMAND = 'cx token me --group admins';

// Checks the token before keeping it, so a bad paste never signs the tab in.
async function verify(token: string): Promise<string | null> {
  const res = await fetch('/cx/v1/admin/status', { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!res) return 'The gateway is unreachable. Check that cx serve is running.';
  if (res.ok) return null;
  if (res.status === 401) return 'This token is not valid here, or it has expired.';
  if (res.status === 403) return 'This token has no admin grant. Issue one for a group listed under admin in values.yaml.';
  const body = await res.json().catch(() => ({}));
  return body.detail ?? `Sign in failed (${res.status}).`;
}

export default function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle('Sign in');

  const submit = async () => {
    const value = token.trim().replace(/^Bearer\s+/i, '');
    if (!value || busy) return;
    setError('');
    setBusy(true);
    const problem = await verify(value);
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    try {
      await session.signIn(value);
      onSignedIn();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="signin">
      <div className="signin-top">
        <Logo size={24} />
        <ThemeToggle />
      </div>
      <AsciiField className="signin-ascii" cols={180} rows={48} variant="rain" fps={12} />
      <main className="signin-main">
        <form className="signin-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <Stack gap="xl">
            <div>
              <Title order={1} fz={24} fw={600} lts={-0.3}>Sign in to the console</Title>
              <Text size="sm" c="dimmed" mt={6}>Use an admin token for this gateway.</Text>
            </div>
            {error && <Alert color="red" variant="light" role="alert">{error}</Alert>}
            <PasswordInput label="Admin token" placeholder="Paste your token" autoFocus required autoComplete="off"
              spellCheck={false} size="md" value={token} disabled={busy} error={!!error}
              onChange={(e) => { setToken(e.currentTarget.value); setError(''); }}
              styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', fontSize: 13 } }} />
            <Button type="submit" size="md" fullWidth disabled={!token.trim()} loading={busy}>Sign in</Button>
            <Divider label="No token yet?" labelPosition="center" />
            <Stack gap={8}>
              <Text size="sm" c="dimmed">On the gateway host, run:</Text>
              <CodeBlock code={COMMAND} />
              <Text size="xs" c="dimmed">
                The group must be listed under <span className="mono">admin</span> in values.yaml. The token stays in this tab only.
              </Text>
            </Stack>
          </Stack>
        </form>
      </main>
      <footer className="signin-foot">
        <Anchor size="xs" c="dimmed" href={DOCS_URL} target="_blank" rel="noreferrer">
          Documentation
        </Anchor>
      </footer>
    </div>
  );
}
