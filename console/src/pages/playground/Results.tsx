// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Badge, Button, Card, Group, Highlight, Progress, Stack, Text, Tooltip } from '@mantine/core';
import { useState } from 'react';
import type { Result } from '../../api';
import { StatusBadge } from '../../ui/status';

// Search results or the sources an answer was built from: score, flags, and the text opened in place
export function Results({ results, asked, spaceNames, compact }: {
  results: Result[]; asked: string; spaceNames: Map<string, string>; compact?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Stack gap="sm">
      {results.map((r, n) => (
        <Card key={r.chunk_id} padding={compact ? 'sm' : 'md'} className="beam result" onClick={() => setOpen(open === r.chunk_id ? null : r.chunk_id)}>
          <Group gap={8} mb={6}>
            <Text size="xs" c="dimmed" className="mono">{n + 1}</Text>
            <Text size="sm" fw={600} lineClamp={2} style={{ flex: '1 1 160px', minWidth: 0 }}>{r.metadata.title ?? r.document_id}</Text>
            {r.flags.map((f) => <StatusBadge key={f} tone="warning">{f.replaceAll('_', ' ')}</StatusBadge>)}
            <Badge color="gray">{r.space_id === '_memory' ? 'Memory' : spaceNames.get(r.space_id) ?? r.space_id}</Badge>
            <Tooltip label="Score, relative to the best result">
              <Group gap={6} wrap="nowrap">
                <Progress w={60} size="sm" value={(r.score / (results[0].score || 1)) * 100} />
                <Text size="xs" c="dimmed" className="tabular">{r.score.toFixed(2)}</Text>
              </Group>
            </Tooltip>
          </Group>
          <Highlight size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }} lineClamp={open === r.chunk_id ? undefined : 3}
            highlight={asked.split(/\W+/).filter((w) => w.length > 3)}>{r.content}</Highlight>
          <Button size="compact-xs" variant="subtle" mt={6} ml={-8} style={{ alignSelf: 'flex-start' }} aria-expanded={open === r.chunk_id}>{open === r.chunk_id ? 'Show less' : 'Show more'}</Button>
          <Group gap="md" mt={8}>
            <Text size="xs" c="dimmed" className="mono">{r.document_id}</Text>
            {r.metadata.source_url && (
              <Anchor size="xs" href={r.metadata.source_url} target="_blank" rel="noreferrer" style={{ wordBreak: 'break-all' }}>{r.metadata.source_url}</Anchor>
            )}
          </Group>
        </Card>
      ))}
    </Stack>
  );
}
