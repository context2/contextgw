// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Link, Modal, Skeleton, Space, Tabs, Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import { Copy, ExternalLink, FileText, Lock, Trash } from '../icons';
import { Fragment, type ReactNode, useState } from 'react';
import { api, type DocumentDetail, useApi } from '../api';
import { Accent, ACCENT, Page, TimeAgo, useGo, useNotice, Meta } from '../ui';
import { useCopy } from '../ui/copy';
import { EntityHeader } from '../ui/Entity';
import { IdChip } from '../ui/IdChip';
import { StatusBadge } from '../ui/status';

const mono = { fontFamily: 'var(--cx-mono)' } as const;
const muted = { color: 'var(--color-text-2)' } as const;

export default function DocumentView({ space, document }: { space: string; document: string }) {
  const view = useApi<DocumentDetail>(`/admin/console/spaces/${encodeURIComponent(space)}/documents/${encodeURIComponent(document)}`);
  const go = useGo();
  const back = () => go('spaces', space);
  const { notify, element } = useNotice();
  const [tab, setTab] = useState('content');
  const [confirm, setConfirm] = useState(false);
  const [copied, copy] = useCopy();
  const d = view.data;

  const remove = async () => {
    setConfirm(false);
    const done = await notify(api(`/admin/console/spaces/${encodeURIComponent(space)}/documents/${encodeURIComponent(document)}`,
      'DELETE'), 'Document removed');
    if (done) back();
  };
  return (
    <Page title={d?.title ?? document} icon={<FileText size={22} />}
      crumbs={[{ label: 'Spaces', to: ['spaces'] }, { label: d?.space_name ?? space, to: ['spaces', space] }, { label: 'Documents', to: ['spaces', space] },
        { label: d?.title ?? document }]}
      tabs={(
        <Tabs className="cx-tabs-only" activeTab={tab} onChange={setTab} aria-label="Document sections">
          <Tabs.TabPane key="content" title="Content" />
          <Tabs.TabPane key="chunks" title={`Chunks${d ? ` (${d.chunks.length})` : ''}`} />
        </Tabs>
      )}
      description={d ? `${d.document_id} in ${d.space_name}` : 'Loading the document'}
      actions={d && (
        <Space size={8}>
          {d.source_url?.startsWith('http') && (
            <Button type="secondary" icon={<ExternalLink size={16} />} href={d.source_url} target="_blank" rel="noreferrer">
              Open source
            </Button>
          )}
          <Tooltip disabled={d.removable} content={`It comes from the ${d.source} source; a sync would bring it back. Remove it there.`}>
            <span>
              <Button type="secondary" icon={<Trash size={16} />} disabled={!d.removable}
                onClick={() => setConfirm(true)}>
                Remove
              </Button>
            </span>
          </Tooltip>
        </Space>
      )}>
      {view.error && <Alert type="error" content={view.error} />}
      {!d && !view.error && <Card bordered><Skeleton animation text={{ rows: 8 }} /></Card>}
      {d && (
        <>
          <EntityHeader status={d.flags.length ? <StatusBadge tone="warning">Flagged by guardrails</StatusBadge> : <StatusBadge tone="success">Indexed</StatusBadge>}
            config={d} configTitle={`${d.title} configuration`} facts={[
              ['Document ID', <IdChip key="id" value={d.document_id} label="document ID" />],
              ['Space', <Link key="space" href={`#/spaces/${encodeURIComponent(space)}`}>{d.space_name}</Link>],
              ['Source', <Tag key="source" bordered size="small">{d.source ?? 'unknown'}</Tag>],
              ...(d.path ? [['File', <span key="file" style={mono}>Uploads / {d.path.split('/').join(' / ')}</span>] as [string, ReactNode]] : []),
              ...(d.source_url ? [['Location', d.source_url.startsWith('http')
                ? <Link key="url" href={d.source_url} target="_blank" rel="noreferrer">{d.source_url}</Link>
                : <span key="url" style={mono}>{d.source_url}</span>] as [string, ReactNode]] : []),
              ['Who may read', d.read.includes('*') ? <Tag key="read" size="small">Everyone who can read the space</Tag>
                : <Space key="read" size={4} wrap>{d.read.map((g) => <Tag key={g} bordered size="small" icon={<Lock size={12} />}>{g}</Tag>)}</Space>],
              ['Updated', <TimeAgo key="updated" iso={d.last_updated} />],
              ['Size', <Meta key="size" items={[`${d.chunks.length} chunks`, `${d.content.length.toLocaleString()} characters`]} />],
            ]} />

          {d.flags.length > 0 && (
            <Alert type="info" icon={<Accent><Lock size={18} /></Accent>}
              content={`Shown as an agent would receive it: the guardrails flagged ${d.flags.map((f) => f.replaceAll('_', ' ')).join(', ')}.`} />
          )}

          <Card bordered>
            {tab === 'content' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button size="small" type="text" icon={<Copy size={14} />} onClick={() => copy(d.content)}>{copied ? 'Copied' : 'Copy'}</Button>
                </div>
                <pre style={{ margin: '8px 0 0', padding: 20, borderRadius: 8, background: 'var(--color-fill-2)',
                  color: 'var(--color-text-1)', maxHeight: 640, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                  ...mono, fontSize: 13, lineHeight: 1.7 }}>
                  {d.content}
                </pre>
              </>
            )}
            {tab === 'chunks' && (
              <Space direction="vertical" size={8} style={{ width: '100%' }}>
                {d.chunks.map((c, i) => (
                  <div key={c.chunk_id} style={{ display: 'flex', gap: 16, alignItems: 'center', padding: '10px 16px',
                    border: '1px solid var(--color-border-2)', borderRadius: 8 }}>
                    <span style={{ ...mono, fontSize: 12, color: ACCENT, minWidth: 28 }}>#{i + 1}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Typography.Text ellipsis style={{ display: 'block', margin: 0, fontSize: 14 }}>
                        {c.heading_path.length ? c.heading_path.map((h, j) => (
                          <Fragment key={j}>{j > 0 && <span style={muted}> › </span>}{h}</Fragment>
                        )) : <span style={muted}>No heading</span>}
                      </Typography.Text>
                      <IdChip value={c.chunk_id} label="chunk ID" />
                    </div>
                    <span style={{ ...muted, fontSize: 12 }}>{c.characters.toLocaleString()} characters</span>
                  </div>
                ))}
              </Space>
            )}
          </Card>
        </>
      )}
      <Modal visible={confirm} onCancel={() => setConfirm(false)} title="Remove this document?" style={{ width: 400 }}
        footer={(
          <Space style={{ width: '100%', justifyContent: 'flex-start' }}>
            <Button type="primary" onClick={remove}>Remove</Button>
            <Button type="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
          </Space>
        )}>
        <Typography.Paragraph style={{ margin: 0 }}>
          {d?.path ? 'Its file is deleted too, and agents' : 'Agents'} can no longer find it in {d?.space_name ?? space}.
        </Typography.Paragraph>
      </Modal>
      {element}
    </Page>
  );
}
