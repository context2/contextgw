// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Anchor, Button, Card, Group, Spoiler, Tabs, Text, Tooltip } from '@mantine/core';
import { Download, ExternalLink, Trash } from '../icons';
import { Fragment, type ReactNode, useState } from 'react';
import { api, download, type DocumentDetail, useApi } from '../api';
import { Confirm, type ConfirmState, CopyButton, ErrorBlock, Grants, Meta, Page, TimeAgo, notify, useGo } from '../ui';
import { routeHref } from '../ui/context';
import { EntityHeader } from '../ui/Entity';
import { IdChip } from '../ui/IdChip';
import { StatusBadge } from '../ui/status';
import { SkeletonDetail } from '../ui/Skeletons';

export default function DocumentView({ space, document }: { space: string; document: string }) {
  const path = `/admin/console/spaces/${encodeURIComponent(space)}/documents/${encodeURIComponent(document)}`;
  const view = useApi<DocumentDetail>(path);
  const go = useGo();
  const [tab, setTab] = useState('content');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const d = view.data;

  const askRemove = () => setConfirm({
    title: 'Remove document?', label: 'Remove', danger: true,
    body: `${d?.path ? 'Its file is deleted too, and agents' : 'Agents'} can no longer find it in ${d?.space_name ?? space}.`,
    run: async () => {
      if (await notify(api(path, 'DELETE'), 'Document removed')) go('spaces', space);
    },
  });
  const uploaded = d?.source === 'upload' && d.path;
  const save = () => {
    if (!d?.path) return;
    const name = d.path.split('/').pop() ?? d.path;
    void notify(download(`/admin/console/spaces/${encodeURIComponent(space)}/files/download?path=${encodeURIComponent(d.path)}`, name),
      `Downloaded ${name}`);
  };
  const title = d?.title ?? (view.error ? document : '');
  return (
    <Page title={title}
      crumbs={[{ label: 'Spaces', to: ['spaces'] }, { label: d?.space_name ?? (view.error ? space : ''), to: ['spaces', space] }, { label: title }]}
      tabs={(
        <Tabs value={tab} onChange={(v) => v && setTab(v)}>
          <Tabs.List>
            <Tabs.Tab value="content">Content</Tabs.Tab>
            <Tabs.Tab value="chunks">Chunks<Text span c="dimmed" size="xs">{d ? ` ${d.chunks.length}` : ''}</Text></Tabs.Tab>
          </Tabs.List>
        </Tabs>
      )}
      actions={d && (
        <>
          {uploaded && <Button variant="default" leftSection={<Download size={14} />} onClick={save}>Download</Button>}
          {d.source_url?.startsWith('http') && (
            <Button variant="default" component="a" href={d.source_url} target="_blank" rel="noreferrer" leftSection={<ExternalLink size={14} />}>
              Original
            </Button>
          )}
          <Tooltip disabled={d.removable} label={`Comes from ${d.source}; a sync would restore it. Remove it there.`}>
            <Button variant="default" leftSection={<Trash size={14} />} disabled={!d.removable} onClick={askRemove}>Remove</Button>
          </Tooltip>
        </>
      )}>
      {view.error && <ErrorBlock error={view.error} />}
      {!d && !view.error && <SkeletonDetail lines={10} />}
      {d && (
        <>
          <EntityHeader status={d.flags.length ? <StatusBadge tone="warning">Flagged</StatusBadge> : <StatusBadge tone="success">Indexed</StatusBadge>}
            config={d} configTitle={d.title} facts={[
              ['Document ID', <IdChip key="id" value={d.document_id} label="document ID" />],
              ['Space', <Anchor key="space" size="sm" href={routeHref('spaces', space)}
                onClick={(e) => { e.preventDefault(); go('spaces', space); }}>{d.space_name}</Anchor>],
              ['Source', d.source ?? 'unknown'],
              ...(d.path ? [['File', <span key="file" className="mono">{d.path}</span>] as [string, ReactNode]] : []),
              ...(d.source_url ? [['Location', d.source_url.startsWith('http')
                ? <Anchor key="url" size="sm" href={d.source_url} target="_blank" rel="noreferrer">{d.source_url}</Anchor>
                : <span key="url" className="mono">{d.source_url}</span>] as [string, ReactNode]] : []),
              ['Readable by', d.read.includes('*') ? 'Anyone who can read the space' : <Grants key="read" value={d.read} />],
              ['Updated', <TimeAgo key="updated" iso={d.last_updated} />],
              ['Size', <Meta key="size" items={[`${d.chunks.length} chunks`, `${d.content.length.toLocaleString()} chars`]} />],
            ]} />

          {d.flags.length > 0 && (
            <Alert color="yellow" variant="light">
              Shown as an agent receives it. Guardrails flagged {d.flags.map((f) => f.replaceAll('_', ' ')).join(', ')}.
            </Alert>
          )}

          {tab === 'content' && (
            <Card padding={0}>
              <Group justify="space-between" px="md" py={8} style={{ borderBottom: '1px solid var(--app-border)' }}>
                <Text size="xs" c="dimmed">{d.content.length.toLocaleString()} characters</Text>
                <CopyButton value={d.content} label="Copy content" />
              </Group>
              <pre className="doc-body">{d.content}</pre>
            </Card>
          )}
          {tab === 'chunks' && (
            <ol className="chunks">
              {d.chunks.map((c, i) => (
                <li key={c.chunk_id} className="chunk">
                  <div className="chunk-head">
                    <span className="chunk-n tabular">{i + 1}</span>
                    <Text size="sm" fw={500} truncate style={{ flex: 1, minWidth: 0 }}>
                      {c.heading_path.length ? c.heading_path.map((h, j) => (
                        <Fragment key={j}>{j > 0 && <Text span c="dimmed"> › </Text>}{h}</Fragment>
                      )) : <Text span c="dimmed">No heading</Text>}
                    </Text>
                    <Text size="xs" c="dimmed" className="tabular">{c.characters.toLocaleString()} chars</Text>
                    <IdChip value={c.chunk_id} label="chunk ID" />
                    <CopyButton value={c.text} label="Copy chunk" />
                  </div>
                  <Spoiler maxHeight={132} showLabel="Show all" hideLabel="Show less" className="chunk-spoiler">
                    <pre className="chunk-text">{c.text}</pre>
                  </Spoiler>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
