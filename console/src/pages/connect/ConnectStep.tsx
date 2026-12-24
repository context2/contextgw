// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, SegmentedControl, Stack, Tabs, Text } from '@mantine/core';
import { type ReactNode, useState } from 'react';
import { ApiError, readableSpaces } from '../../api';
import { Check, ExternalLink } from '../../icons';
import { CodeBlock, Section } from '../../ui';
import { stamp } from '../../ui/stamp';
import { KeyField } from './KeyCard';
import { APPS, CLIENTS, SIGN_IN, clientById, snippets } from './clients';
import { TryIt } from './TryIt';

export interface Issued { token: string; subject: string; groups: string[]; act: string | null; expires_in: number | null }
export interface Made { issued: Issued; access: string }  // the key, and the name of the access it was made with
export interface Hints { skills: boolean; forSkills: boolean }

const expiry = (seconds: number | null) => (!seconds || seconds > 5 * 365 * 86400 ? 'Does not expire' : stamp(new Date(Date.now() + seconds * 1000).toISOString(), 'local'));

// Three plain steps under the setup
const Steps = ({ items }: { items: string[] }) => <ol className="plain-steps">{items.map((s) => <li key={s}>{s}</li>)}</ol>;

// Sign in: only the address, and what to do in the app
function SignIn({ address, onCopied }: { address: string; onCopied: () => void }) {
  const [app, setApp] = useState(APPS[0].id);
  const chosen = APPS.find((a) => a.id === app) ?? APPS[0];
  return (
    <Stack gap="lg">
      <Text size="sm" c="dimmed">No key needed. You sign in, and the app then appears under Apps.</Text>
      <div>
        <Text size="sm" c="dimmed" mb={8}>The address of this gateway.</Text>
        <CodeBlock code={address} onCopy={onCopied} />
      </div>
      <SegmentedControl size="xs" aria-label="App" value={app} onChange={setApp} data={APPS.map((a) => ({ value: a.id, label: a.name }))} />
      <Steps items={chosen.steps} />
    </Stack>
  );
}

// What the chosen option builds from the key: the setup, three steps, a check and what the key can do
export function ConnectStep({ choice, onChoice, made, origin, onCopied, hints, footer, onAnother }: {
  choice: string; onChoice: (id: string) => void; made: Made | null; origin: string; onCopied: () => void; hints: Hints; footer: ReactNode; onAnother: () => void;
}) {
  const client = clientById(choice) ?? CLIENTS[0];
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const issued = made?.issued;
  const list = issued && client.id !== SIGN_IN ? snippets(client.id, origin, issued.token) : [];
  const run = async () => {
    if (!issued) return;
    setBusy(true);
    try {
      const n = await readableSpaces(issued.token);
      setCheck({ ok: true, text: n ? `Connected. ${n} ${n === 1 ? 'space' : 'spaces'} readable.` : 'Connected. No spaces readable yet.' });
    } catch (e) {
      setCheck({ ok: false, text: e instanceof ApiError && e.status === 401 ? 'The gateway did not accept this key.' : 'Could not reach the gateway. Try again.' });
    } finally { setBusy(false); }
  };
  const snip = (s: ReturnType<typeof snippets>[number]) => (
    <div>
      <Text size="sm" c="dimmed" mb={8}>{s.note}</Text>
      <CodeBlock code={s.code} onCopy={onCopied} />
      {s.link && (
        <Button component="a" href={s.link.href} mt="sm" variant="default" leftSection={<ExternalLink size={14} />}>{s.link.label}</Button>
      )}
    </div>
  );

  return (
    <>
      {issued && made && (
        <Section title="Your key" description="Shown once. Copy it before you leave."
          footer={<Button variant="subtle" onClick={onAnother}>Make another key</Button>}>
          <Stack gap="lg">
            <KeyField token={issued.token} onCopied={onCopied} />
            <dl className="facts key-facts">
              {([
                ['Agent', issued.subject], ['Access', made.access], ['Expires', expiry(issued.expires_in)], ['Acts for', issued.act ?? 'No user'],
                ['Groups', issued.groups.length ? <span className="skill-chips">{issued.groups.map((g) => <Badge key={g} color="gray" variant="light">{g}</Badge>)}</span> : 'None'],
              ] as [string, React.ReactNode][]).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          </Stack>
        </Section>
      )}

      <Section title={client.keyless ? 'Connect an app that signs in' : `Connect ${client.name}`} description={client.keyless ? 'No key needed for these apps.' : 'Copy this into your client.'}
        actions={(
          <div className="client-switch">
            <SegmentedControl size="xs" aria-label="Client" value={client.id} onChange={(v) => { setCheck(null); onChoice(v); }}
              data={CLIENTS.filter((c) => issued || c.keyless).map((c) => ({ value: c.id, label: c.keyless ? 'Sign in' : c.name }))} />
          </div>
        )}>
        <Stack gap="lg">
          {client.keyless ? <SignIn address={`${origin}/mcp`} onCopied={onCopied} /> : (
            <>
              {list.length === 1 ? snip(list[0]) : (
                <Tabs key={client.id} defaultValue={list[0]?.label}>
                  <Tabs.List>{list.map((s) => <Tabs.Tab key={s.label} value={s.label}>{s.label}</Tabs.Tab>)}</Tabs.List>
                  {list.map((s) => <Tabs.Panel key={s.label} value={s.label} pt="md">{snip(s)}</Tabs.Panel>)}
                </Tabs>
              )}
              <Steps items={client.steps} />
            </>
          )}
        </Stack>
      </Section>

      {issued && !client.keyless && (
        <Section title="Check connection" description="Test the key against the gateway.">
          <Group gap="md" align="center">
            <Button variant="default" loading={busy} onClick={() => void run()}>Check connection</Button>
            <span role="status" className="check-result" data-ok={check?.ok || undefined}>
              {check && (<>{check.ok && <Check size={14} />} {check.text}</>)}
            </span>
          </Group>
        </Section>
      )}

      <TryIt skills={hints.skills} first={hints.forSkills} footer={footer} />
    </>
  );
}
