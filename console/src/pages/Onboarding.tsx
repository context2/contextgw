// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A new workspace's first run: name it, add organizations if wanted, then pick what to do first.
import { Anchor, Button, Group, Stack, Stepper, Text, TextInput, Title, UnstyledButton } from '@mantine/core';
import { useState } from 'react';
import { type Tenant, consoleCall, session, useApi } from '../api';
import { EMPTY_ICON, Plus, UserPlus } from '../icons';
import { CodeBlock, EmptyBlock, toast, useTitle } from '../ui';
import { IdChip } from '../ui/IdChip';
import { InviteDialog } from '../ui/InviteDialog';
import { Loading } from '../ui/Loading';
import { Logo } from '../ui/Logo';
import { type Draft, OrgDialog, type Orgs, ORGS_PATH, atCap, treeOf } from '../ui/OrgDialog';
import { Orb } from '../ui/Orb';
import { AccountMenu, ThemeToggle } from '../ui/Shell';

const NEXT = [
  { id: 'spaces', art: 'spaces', title: 'Create a space', text: 'A space holds documents and who may read them.' },
  { id: 'spaces', art: 'documents', title: 'Add documents', text: 'Upload files, or connect a folder or a source.' },
  { id: 'connect', art: 'agents', title: 'Connect an agent', text: 'Issue a token there and point your agent at the MCP address.' },
  { id: 'search', art: 'search', title: 'Try the Playground', text: 'Ask a question and see what an agent would get.' },
] as const;

const firstName = () => (session.claims().name ?? '').split(' ')[0] || (session.claims().email ?? '').split('@')[0];

export default function Onboarding({ tenant, onDone }: { tenant: Tenant; onDone: (page: string) => void }) {
  useTitle('Set up your workspace');
  const [step, setStep] = useState(0);
  const [name, setName] = useState(tenant.name);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [inviting, setInviting] = useState(false);
  const view = useApi<Orgs>(step >= 1 ? ORGS_PATH : null);
  const orgs = view.data ? treeOf(view.data) : [];
  const limit = view.data?.limit ?? { orgs: tenant.limit_orgs, used: orgs.length || 1, plan: null };
  const full = atCap(limit);
  const mcp = `${window.location.origin}/mcp`;

  const named = async () => {
    setBusy(true);
    try {
      await consoleCall('onboarding', { name: name.trim() });
      setStep(1);
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const finish = async (page: string) => {
    setBusy(true);
    try {
      await consoleCall('onboarding', { done: true });
      await session.load();
      onDone(page);
    } catch (e) {
      toast('error', (e as Error).message);
      setBusy(false);
    }
  };
  const add = () => setDraft({ org_id: '', name: '', description: '', parent: tenant.org_id, editing: false });

  return (
    <div className="signin">
      <div className="signin-top"><Logo size={24} /><Group gap={8}><ThemeToggle /><AccountMenu compact /></Group></div>
      <main className="signin-main">
        <Stack gap="lg" className="signin-form onboarding">
          <Stepper active={step} onStepClick={(s) => s < step && setStep(s)} size="sm" allowNextStepsSelect={false}>
            <Stepper.Step label="Workspace" description="Name it">
              <Stack gap="md" mt="md">
                <div>
                  <Title order={1} fz={24} fw={600} lts={-0.3}>Welcome{firstName() ? `, ${firstName()}` : ''}</Title>
                  <Text size="sm" c="dimmed" mt={6}>Your workspace keeps your spaces, documents, agents and tokens. Only you and people you invite can see it.</Text>
                </div>
                <Group gap="md" wrap="nowrap" align="flex-end">
                  <Orb name={name.trim() || tenant.name} size={40} />
                  <TextInput label="Workspace name" value={name} maxLength={80} style={{ flex: 1 }} data-autofocus
                    onChange={(e) => setName(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && void named()} />
                </Group>
                <Group gap={8}><Text size="xs" c="dimmed">Handle</Text><IdChip value={tenant.org_id} label="handle" /></Group>
                <Group justify="flex-end"><Button loading={busy} disabled={!name.trim()} onClick={() => void named()}>Continue</Button></Group>
              </Stack>
            </Stepper.Step>
            <Stepper.Step label="Organizations" description="Optional">
              <Stack gap="md" mt="md">
                <div>
                  <Title order={2} fz={20} fw={600} lts={-0.3}>Organizations</Title>
                  <Text size="sm" c="dimmed" mt={6}>
                    Split your work into organizations, each with its own spaces and tokens.
                    {limit.orgs !== null && ` Your plan includes ${limit.orgs}, this workspace counts as one.`}
                  </Text>
                </div>
                {view.error ? <Text size="sm" c="red">{view.error}</Text> : !view.data ? <Loading compact /> : orgs.length <= 1 ? (
                  <EmptyBlock art="orgs" title="Just this workspace for now" description="Add one for a team or a project, now or later on the Organizations page." />
                ) : (
                  <Stack gap={6} className="onboarding-orgs">
                    {orgs.map((o) => (
                      <Group key={o.org_id} gap={10} wrap="nowrap" style={{ paddingLeft: (o.depth ?? 0) * 16 }}>
                        <Orb name={o.name} size={24} /><Text size="sm" fw={500}>{o.name}</Text><Text size="xs" c="dimmed" className="mono">{o.org_id}</Text>
                      </Group>
                    ))}
                  </Stack>
                )}
                <Group justify="space-between">
                  <Group gap={10}>
                    <Button variant="default" leftSection={<Plus size={14} />} disabled={full || !view.data} onClick={add}>Add organization</Button>
                    {limit.orgs !== null && (
                      <Text size="xs" c="dimmed" className="tabular">
                        {full ? `${limit.used} of ${limit.orgs}: the ${limit.plan ?? 'current'} plan allows no more` : `${limit.used} of ${limit.orgs}`}
                      </Text>
                    )}
                  </Group>
                  <Group gap={8}>
                    <Button variant="subtle" onClick={() => setStep(2)}>Skip</Button>
                    <Button onClick={() => setStep(2)}>Continue</Button>
                  </Group>
                </Group>
              </Stack>
            </Stepper.Step>
            <Stepper.Step label="Next" description="Start">
              <Stack gap="md" mt="md">
                <div>
                  <Title order={2} fz={20} fw={600} lts={-0.3}>What to do next</Title>
                  <Text size="sm" c="dimmed" mt={6}>Pick one to start with. Overview keeps a checklist of the rest.</Text>
                </div>
                <div className="onboarding-next">
                  {NEXT.map((n) => {
                    const Pic = EMPTY_ICON[n.art];
                    return (
                      <UnstyledButton key={n.title} className="choice onboarding-card" disabled={busy} onClick={() => void finish(n.id)}>
                        <span className="empty-icon" aria-hidden="true"><Pic size={20} /></span>
                        <Text size="sm" fw={600}>{n.title}</Text>
                        <Text size="xs" c="dimmed">{n.text}</Text>
                      </UnstyledButton>
                    );
                  })}
                </div>
                <div>
                  <Text size="xs" c="dimmed" mb={6}>Your MCP address</Text>
                  <CodeBlock code={mcp} />
                </div>
                <Group justify="space-between">
                  <Anchor component="button" type="button" size="sm" onClick={() => setInviting(true)}>
                    <Group gap={6} component="span"><UserPlus size={14} />Invite a teammate</Group>
                  </Anchor>
                  <Button loading={busy} onClick={() => void finish('overview')}>Go to my workspace</Button>
                </Group>
              </Stack>
            </Stepper.Step>
          </Stepper>
        </Stack>
      </main>
      <OrgDialog draft={draft} onChange={setDraft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); view.reload(); }}
        parents={orgs.map((o) => ({ value: o.org_id, label: o.name }))} topLevel={false} />
      <InviteDialog opened={inviting} orgs={orgs.length ? orgs.map((o) => ({ value: o.org_id, label: o.name })) : [{ value: tenant.org_id, label: name }]}
        onClose={() => setInviting(false)} />
    </div>
  );
}
