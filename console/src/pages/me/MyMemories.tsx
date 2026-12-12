// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Card, Group, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { Trash } from '../../icons';
import { Confirm, type ConfirmState, EmptyBlock, ErrorBlock, Page, notify, relativeTime } from '../../ui';
import { Loading } from '../../ui/Loading';

interface Memory { chunk_id: string; content: string; metadata: { last_updated?: string; importance?: number } }

// What agents remember about the signed-in person, newest first, each one forgettable
export default function MyMemories() {
  const view = useApi<{ results: Memory[] }>('/memories?top_k=50');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const forget = (id?: string) => setConfirm({
    title: id ? 'Forget this?' : 'Forget everything?', label: 'Forget', danger: true,
    body: id ? 'It is removed for good.' : 'Everything remembered about you is removed for good.',
    run: async () => {
      await notify(api(`/memories${id ? `?memory_id=${encodeURIComponent(id)}` : ''}`, 'DELETE'), 'Forgotten');
      view.reload();
    },
  });
  const all = view.data?.results ?? [];
  return (
    <Page title="My memories" description="What agents have remembered about you, so they can help you across conversations."
      actions={all.length > 0 && <Button variant="default" color="red" leftSection={<Trash size={13} />} onClick={() => forget()}>Forget everything</Button>}>
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading compact />
        : all.length === 0 ? <EmptyBlock art="search" title="Nothing remembered yet" description="Memories appear when an agent saves something you told it." />
          : (
            <Stack gap="sm">
              {all.map((m) => (
                <Card key={m.chunk_id} padding="md">
                  <Group justify="space-between" wrap="nowrap" align="flex-start">
                    <div style={{ minWidth: 0 }}>
                      <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.content}</Text>
                      <Text size="xs" c="dimmed" mt={4}>Updated {relativeTime(m.metadata.last_updated)}</Text>
                    </div>
                    <Button variant="subtle" color="red" size="compact-sm" onClick={() => forget(m.chunk_id)}>Forget</Button>
                  </Group>
                </Card>
              ))}
            </Stack>
          )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
