// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Button, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { AsciiField } from '../ui/Ascii';
import { Logo } from '../ui/Logo';
import { ThemeToggle } from '../ui/Shell';
import { useTitle } from '../ui';

interface Details { client_name: string; redirect_host: string; scopes: string[]; person: string }
const MARKER = { 'X-CX-Console': '1' };
const MEANING: Record<string, string> = {
  'cx:search': 'Search what you may read', 'cx:read': 'Read documents, memories and tables you may read', 'cx:write': 'Add documents and memories as you',
};

// An app asks to use the gateway as the signed-in person: they see who is asking, and for what, before anything is granted
export default function Authorize() {
  useTitle('Authorize');
  const token = new URLSearchParams(window.location.search).get('request') ?? '';
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch(`/cx/v1/console/authorize?request=${encodeURIComponent(token)}`, { headers: MARKER }).then(async (res) => {
      if (res.ok) setDetails(await res.json());
      else setError((await res.json().catch(() => ({}))).detail ?? 'This request cannot be shown.');
    }).catch(() => setError('The gateway is unreachable.'));
  }, [token]);

  const answer = async (decision: 'allow' | 'deny') => {
    setBusy(true);
    const res = await fetch('/cx/v1/console/authorize', {
      method: 'POST', headers: { ...MARKER, 'Content-Type': 'application/json' }, body: JSON.stringify({ request: token, decision }),
    }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok && body.redirect) window.location.assign(body.redirect);
    else { setBusy(false); setError(body.detail ?? 'The answer could not be sent. Start again from the app.'); }
  };

  return (
    <div className="signin">
      <div className="signin-top"><Logo size={24} /><ThemeToggle /></div>
      <AsciiField className="signin-ascii" cols={180} rows={48} variant="rain" fps={12} />
      <main className="signin-main">
        <Stack gap="lg" className="signin-form">
          {error && <Alert color="red" variant="light" role="alert">{error}</Alert>}
          {details && (
            <>
              <div>
                <Title order={1} fz={24} fw={600} lts={-0.3}>Allow {details.client_name}?</Title>
                <Text size="sm" c="dimmed" mt={6}>
                  This app asks to use Context Gateway as <b>{details.person}</b>. It will send you back to <b>{details.redirect_host}</b>.
                </Text>
              </div>
              <Stack gap={6}>
                {details.scopes.map((s) => (
                  <Group key={s} gap={8} wrap="nowrap"><Badge color="gray" variant="light">{s}</Badge><Text size="sm">{MEANING[s] ?? s}</Text></Group>
                ))}
              </Stack>
              <Text size="xs" c="dimmed">It sees only what you can see, and you can revoke it later.</Text>
              <Group grow>
                <Button variant="default" disabled={busy} onClick={() => void answer('deny')}>Deny</Button>
                <Button loading={busy} onClick={() => void answer('allow')}>Allow</Button>
              </Group>
            </>
          )}
        </Stack>
      </main>
    </div>
  );
}
