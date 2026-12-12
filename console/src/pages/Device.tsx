// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Button, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { session } from '../api';
import { AsciiField } from '../ui/Ascii';
import { Logo } from '../ui/Logo';
import { ThemeToggle } from '../ui/Shell';
import { useTitle } from '../ui';

interface Details { client_name: string; scopes: string[]; person: string }
const MARKER = { 'X-CX-Console': '1' };

// A command line shows a code; the signed-in person checks it and approves, and the command line is signed in
export default function Device() {
  useTitle('Approve a sign-in');
  const [code, setCode] = useState(new URLSearchParams(window.location.search).get('user_code') ?? '');
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'approved' | 'denied' | null>(null);

  useEffect(() => {  // the person signs in with the provider first, and comes back to this page
    void session.load().then((ok) => {
      if (!ok) window.location.assign(`/console/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    });
  }, []);

  const look = async () => {
    setError('');
    setBusy(true);
    const res = await fetch(`/cx/v1/console/device?user_code=${encodeURIComponent(code.trim())}`, { headers: MARKER }).catch(() => null);
    setBusy(false);
    if (res?.ok) setDetails(await res.json());
    else setError(res ? (await res.json().catch(() => ({}))).detail ?? 'That code is not valid.' : 'The gateway is unreachable.');
  };
  const answer = async (decision: 'allow' | 'deny') => {
    setBusy(true);
    const res = await fetch('/cx/v1/console/device', {
      method: 'POST', headers: { ...MARKER, 'Content-Type': 'application/json' }, body: JSON.stringify({ user_code: code.trim(), decision }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) setDone(decision === 'allow' ? 'approved' : 'denied');
    else setError('The answer could not be sent. Run the command again.');
  };
  useEffect(() => { if (code && !details && !done) void look(); }, []);  // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="signin">
      <div className="signin-top"><Logo size={24} /><ThemeToggle /></div>
      <AsciiField className="signin-ascii" cols={180} rows={48} variant="rain" fps={12} />
      <main className="signin-main">
        <Stack gap="lg" className="signin-form">
          {error && <Alert color="red" variant="light" role="alert">{error}</Alert>}
          {done ? (
            <div>
              <Title order={1} fz={24} fw={600} lts={-0.3}>{done === 'approved' ? 'Approved' : 'Denied'}</Title>
              <Text size="sm" c="dimmed" mt={6}>{done === 'approved' ? 'You can return to the terminal: it is signed in.' : 'Nothing was signed in.'}</Text>
            </div>
          ) : details ? (
            <>
              <div>
                <Title order={1} fz={24} fw={600} lts={-0.3}>Sign in {details.client_name}?</Title>
                <Text size="sm" c="dimmed" mt={6}>Check that the code <b>{code}</b> is the one in your terminal. It will act as <b>{details.person}</b>.</Text>
              </div>
              <Group gap={6}>{details.scopes.map((s) => <Badge key={s} color="gray" variant="light">{s}</Badge>)}</Group>
              <Group grow>
                <Button variant="default" disabled={busy} onClick={() => void answer('deny')}>Deny</Button>
                <Button loading={busy} onClick={() => void answer('allow')}>Approve</Button>
              </Group>
            </>
          ) : (
            <>
              <div>
                <Title order={1} fz={24} fw={600} lts={-0.3}>Enter the code</Title>
                <Text size="sm" c="dimmed" mt={6}>It is shown in the terminal where you ran <code>cx login</code>.</Text>
              </div>
              <TextInput label="Code" placeholder="ABCD-EFGH" value={code} autoFocus autoComplete="off" onChange={(e) => setCode(e.currentTarget.value.toUpperCase())} />
              <Button loading={busy} disabled={!code.trim()} onClick={() => void look()}>Continue</Button>
            </>
          )}
        </Stack>
      </main>
    </div>
  );
}
