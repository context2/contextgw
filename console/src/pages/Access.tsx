// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Card, Group, SimpleGrid, Skeleton, Stack, TagsInput, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api } from '../api';
import { ErrorBlock, Page } from '../ui';
import { StatusBadge } from '../ui/status';

interface Decision { space_id: string; allowed: boolean; reason: string; space_read: string[]; document_read: string[] }

export default function Access() {
  const [form, setForm] = useState({ document_id: '', subject: '', act: '', groups: [] as string[] });
  const [state, setState] = useState<{ busy?: boolean; error?: string; results?: Decision[] }>({});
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
    <Page title="Access" description="Check why an agent can or cannot read a document.">
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); void explain(); }}>
          <Stack>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <TextInput label="Document ID" required value={form.document_id}
                onChange={(e) => set({ document_id: e.currentTarget.value })} />
              <TextInput label="Agent" required value={form.subject} onChange={(e) => set({ subject: e.currentTarget.value })} />
              <TagsInput label="Groups" description="Press Enter after each one" value={form.groups}
                onChange={(groups) => set({ groups })} />
              <TextInput label="Acting for" description="Optional user" value={form.act}
                onChange={(e) => set({ act: e.currentTarget.value })} />
            </SimpleGrid>
            <Group>
              <Button type="submit" loading={state.busy} disabled={!form.document_id.trim() || !form.subject.trim()}>Check access</Button>
            </Group>
          </Stack>
        </form>
      </Card>
      {state.busy && <Skeleton height={110} radius="md" />}
      {state.error && <ErrorBlock error={state.error} />}
      {state.results?.map((r) => (
        <Card key={r.space_id}>
          <Group justify="space-between">
            <Text fw={600}>{r.space_id}</Text>
            <StatusBadge tone={r.allowed ? 'success' : 'danger'}>{r.allowed ? 'Can read' : 'Cannot read'}</StatusBadge>
          </Group>
          <Text size="sm" mt={6}>{r.allowed ? 'Both the space and the document allow this caller.' : `Blocked: ${r.reason}.`}</Text>
          <Text size="xs" c="dimmed" mt={6}>
            Space readers: {r.space_read.join(', ') || 'none'}. Document readers: {r.document_read.join(', ') || 'none'}.
          </Text>
        </Card>
      ))}
    </Page>
  );
}
