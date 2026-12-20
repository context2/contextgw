// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Autocomplete, Button, Card, Group, Stack, TagsInput, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../api';
import { ErrorBlock, FormGrid, Page, Section } from '../ui';
import { Orb } from '../ui/Orb';
import { useGroupChoices } from './groups';
import { StatusBadge } from '../ui/status';
import { Loading } from '../ui/Loading';

interface Decision { space_id: string; allowed: boolean; reason: string; space_read: string[]; document_read: string[] }

export default function Access() {
  const choices = useGroupChoices();
  const [form, setForm] = useState({ document_id: '', subject: '', act: '', groups: [] as string[] });
  const [state, setState] = useState<{ busy?: boolean; error?: string; results?: Decision[] }>({});
  const graph = useApi<{ spaces: { documents: { document_id: string }[] }[] }>('/graph');
  const agents = useApi<{ agents: { agent: string }[] }>('/admin/console/agents');
  const documents = [...new Set(graph.data?.spaces.flatMap((s) => s.documents.map((d) => d.document_id)) ?? [])];
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  const explain = async () => {
    setState({ busy: true });
    try {
      const { results } = await api<{ results: Decision[] }>('/admin/console/explain', 'POST', {
        document_id: form.document_id.trim(), subject: form.subject.trim(), groups: form.groups,
        ...(form.act.trim() && { act: form.act.trim() }),
      });
      setState({ results });
    } catch (e) {
      setState({ error: (e as Error).message });
    }
  };

  return (
    <Page title="Access" description="Check why an agent, or a person, can or cannot read a document.">
      <Section title="Request" description="The document, and who is asking for it.">
        <form onSubmit={(e) => { e.preventDefault(); void explain(); }}>
          <Stack>
            <FormGrid>
              <Autocomplete label="Document ID" required placeholder="handbook/deploy" data={documents} value={form.document_id}
                onChange={(document_id) => set({ document_id })} />
              <Autocomplete label="Agent" required placeholder="support-bot" data={agents.data?.agents.map((a) => a.agent) ?? []} value={form.subject}
                onChange={(subject) => set({ subject })} />
              <TagsInput label="Groups" placeholder="engineering" description="Press Enter after each one" value={form.groups} data={choices}
                onChange={(groups) => set({ groups })} />
              <TextInput label="Acting for" placeholder="alice" description="Optional user" value={form.act}
                onChange={(e) => set({ act: e.currentTarget.value })} />
            </FormGrid>
            <Group>
              <Button type="submit" loading={state.busy} disabled={!form.document_id.trim() || !form.subject.trim()}>Check access</Button>
            </Group>
          </Stack>
        </form>
      </Section>
      {state.busy && <Loading compact />}
      {state.error && <ErrorBlock error={state.error} />}
      {state.results?.map((r) => {
        const space = r.reason !== 'no read grant on the space';
        return (
          <Card key={r.space_id}>
            <Group justify="space-between" mb="md">
              <Text size="sm">{r.allowed ? 'Both the space and the document allow this caller.' : `Blocked: ${r.reason}.`}</Text>
              <StatusBadge tone={r.allowed ? 'success' : 'danger'}>{r.allowed ? 'Can read' : 'Cannot read'}</StatusBadge>
            </Group>
            <div className="path">
              <div className="path-node" data-state="ok"><Orb name={form.subject} size={32} /><b>{form.subject}</b><span>caller</span></div>
              <i data-state={space ? 'ok' : 'no'} />
              <div className="path-node" data-state={space ? 'ok' : 'no'}><b>{r.space_id}</b><span>readers: {r.space_read.join(', ') || 'none'}</span></div>
              <i data-state={r.allowed ? 'ok' : space ? 'no' : 'off'} />
              <div className="path-node" data-state={r.allowed ? 'ok' : space ? 'no' : 'off'}><b>{form.document_id}</b><span>readers: {r.document_read.join(', ') || 'none'}</span></div>
            </div>
          </Card>
        );
      })}
    </Page>
  );
}
