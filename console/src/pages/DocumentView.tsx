// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Link, Modal, Skeleton, Space, Tabs, Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import { Copy, ExternalLink, FileText, Lock, Trash } from '../icons';
import { Fragment, type ReactNode, useState } from 'react';
import { api, type DocumentDetail, useApi } from '../api';
import { Accent, ACCENT, Page, relativeTime, useGo, useNotice, Meta } from '../ui';

const mono = { fontFamily: 'var(--cx-mono)' } as const;
const muted = { color: 'var(--color-text-2)' } as const;

export default function DocumentView({ space, document }: { space: string; document: string }) {
  const view = useApi<DocumentDetail>(`/admin/console/spaces/${encodeURIComponent(space)}/documents/${encodeURIComponent(document)}`);
  const go = useGo();
  const back = () => go('spaces', space);
  const { notify, element } = useNotice();
  const [tab, setTab] = useState('content');
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const d = view.data;

  const remove = async () => {
    setConfirm(false);
    const done = await notify(api(`/admin/console/spaces/${encodeURIComponent(space)}/documents/${encodeURIComponent(document)}`,
      'DELETE'), 'Document removed');
    if (done) back();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(d?.content ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
    }
  };

  return (
    <Page title={d?.title ?? document} icon={<FileText size={22} />} back={{ label: d?.space_name ?? space, onClick: back }}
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
          <Card bordered title="About">
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 160px) minmax(0, 1fr)', rowGap: 10, columnGap: 16, fontSize: 14 }}>
              <Fact label="Source"><Tag bordered size="small">{d.source ?? 'unknown'}</Tag></Fact>
              {d.path && <Fact label="File"><span style={mono}>Uploads / {d.path.split('/').join(' / ')}</span></Fact>}
              {d.source_url && (
                <Fact label="Location">
                  {d.source_url.startsWith('http')
                    ? <Link href={d.source_url} target="_blank" rel="noreferrer" style={{ wordBreak: 'break-all' }}>{d.source_url}</Link>
                    : <span style={{ ...mono, wordBreak: 'break-all' }}>{d.source_url}</span>}
                </Fact>
              )}
              <Fact label="Who may read">
                <Space size={4} wrap>
                  {d.read.includes('*') ? <Tag size="small">Everyone who can read the space</Tag>
                    : d.read.map((g) => <Tag key={g} bordered size="small" icon={<Lock size={12} />}>{g}</Tag>)}
                </Space>
              </Fact>
              <Fact label="Updated">
                <Tooltip content={d.last_updated ? new Date(d.last_updated).toLocaleString() : ''} disabled={!d.last_updated}>
                  <span>{relativeTime(d.last_updated)}</span>
                </Tooltip>
              </Fact>
              <Fact label="Size"><Meta items={[`${d.chunks.length} chunks`, `${d.content.length.toLocaleString()} characters`]} /></Fact>
            </div>
          </Card>

          {d.flags.length > 0 && (
            <Alert type="info" icon={<Accent><Lock size={18} /></Accent>}
              content={`Shown as an agent would receive it: the guardrails flagged ${d.flags.map((f) => f.replaceAll('_', ' ')).join(', ')}.`} />
          )}

          <Card bordered>
            <Tabs activeTab={tab} onChange={setTab}
              extra={tab === 'content' && (
                <Button size="small" type="text" icon={<Copy size={14} />} onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
              )}>
              <Tabs.TabPane key="content" title="Content">
                <pre style={{ margin: '8px 0 0', padding: 20, borderRadius: 4, background: 'var(--color-fill-2)',
                  color: 'var(--color-text-1)', maxHeight: 640, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                  ...mono, fontSize: 13, lineHeight: 1.7 }}>
                  {d.content}
                </pre>
              </Tabs.TabPane>
              <Tabs.TabPane key="chunks" title={`Chunks (${d.chunks.length})`}>
                <Space direction="vertical" size={8} style={{ width: '100%', marginTop: 8 }}>
                  {d.chunks.map((c, i) => (
                    <div key={c.chunk_id} style={{ display: 'flex', gap: 16, alignItems: 'center', padding: '10px 16px',
                      border: '1px solid var(--color-border-2)', borderRadius: 4 }}>
                      <span style={{ ...mono, fontSize: 12, color: ACCENT, minWidth: 28 }}>#{i + 1}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Typography.Text ellipsis style={{ display: 'block', margin: 0, fontSize: 14 }}>
                          {c.heading_path.length ? c.heading_path.map((h, j) => (
                            <Fragment key={j}>{j > 0 && <span style={muted}> › </span>}{h}</Fragment>
                          )) : <span style={muted}>No heading</span>}
                        </Typography.Text>
                        <span style={{ ...mono, ...muted, fontSize: 12 }}>{c.chunk_id}</span>
                      </div>
                      <span style={{ ...muted, fontSize: 12 }}>{c.characters.toLocaleString()} characters</span>
                    </div>
                  ))}
                </Space>
              </Tabs.TabPane>
            </Tabs>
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

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span style={muted}>{label}</span>
      <div style={{ minWidth: 0 }}>{children}</div>
    </>
  );
}
