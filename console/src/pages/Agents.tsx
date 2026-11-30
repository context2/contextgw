// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Avatar, Button, Card, Grid, Modal, Progress, Table, Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import { Bot, Gauge, MessageSquare, Trash, Users } from '../icons';
import { useState } from 'react';
import { api, useApi, useLive } from '../api';
import { ACCENT, ListShell, Page, relativeTime, Stat, tint, useGo, useListing, useNotice, Meta } from '../ui';
import { IdChip } from '../ui/IdChip';
import { RowMenu } from '../ui/RowMenu';

interface Memory { memory_id: string; content: string; importance: number; last_updated: string | null }
interface Agent {
  agent: string;
  usage: { tokens_per_day: number | null; tokens_remaining?: number; resets_at?: number };
  owners: { user: string | null; memories: Memory[] }[];
}
interface Agents { agents: Agent[]; memory_scope: 'agent' | 'user'; memory_ttl_days: number }
type Forget = { memory_id?: string; agent?: string; user?: string | null; label: string };

const caption = { color: 'var(--color-text-3)', fontSize: 12 } as const;

export default function AgentsPage() {
  const view = useApi<Agents>('/admin/console/agents');
  useLive(view.refresh);
  const { notify, element } = useNotice();
  const [confirm, setConfirm] = useState<Forget | null>(null);

  const forget = async (f: Forget) => {
    setConfirm(null);
    const { label: _, ...body } = f;
    await notify(api('/admin/console/memories/forget', 'POST', body), 'Forgotten');
    view.refresh();
  };
  const data = view.data;
  const agents = data?.agents ?? [];
  const memories = (a: Agent) => a.owners.reduce((n, o) => n + o.memories.length, 0);
  const usedOf = (a: Agent) => {
    const quota = a.usage.tokens_per_day;
    return quota ? quota - (a.usage.tokens_remaining ?? quota) : 0;
  };
  const list = useListing(agents, {
    search: (a) => [a.agent, ...a.owners.map((o) => o.user)],
    sorts: { agent: (a) => a.agent.toLowerCase(), memories: memories, users: (a) => a.owners.length, used: usedOf },
    sort: ['agent', 'asc'],
  });
  const users = new Set(agents.flatMap((a) => a.owners.map((o) => o.user ?? `${a.agent}:self`)));
  const quota = agents.find((a) => a.usage.tokens_per_day)?.usage.tokens_per_day ?? null;
  const figure = (n: number | string) => (data ? n : '—');
  const go = useGo();

  const columns: TableColumnProps<Agent>[] = [
    {
      title: 'Agent', dataIndex: 'agent', ...list.sortable('agent'),
      render: (_: unknown, a: Agent) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <Avatar size={32} shape="square" style={{ backgroundColor: tint(0.12), color: ACCENT, flexShrink: 0 }}>
            <Bot size={18} />
          </Avatar>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{a.agent}</div>
            <IdChip value={`agent:${a.agent}`} label="agent ID" />
          </div>
        </div>
      ),
    },
    {
      title: 'Memories', dataIndex: 'memories', width: 130, ...list.sortable('memories'),
      render: (_: unknown, a: Agent) => <Typography.Text>{memories(a)}</Typography.Text>,
    },
    {
      title: 'Users', dataIndex: 'users', width: 110, ...list.sortable('users'),
      render: (_: unknown, a: Agent) => <Typography.Text>{a.owners.length}</Typography.Text>,
    },
    {
      title: 'Tokens Today', dataIndex: 'used', width: 260, ...list.sortable('used'),
      render: (_: unknown, a: Agent) => {
        const q = a.usage.tokens_per_day;
        if (!q) return <Tag size="small" bordered>No daily quota</Tag>;
        const used = usedOf(a);
        const pct = Math.min(100, (used / q) * 100);
        return (
          <Tooltip content={a.usage.resets_at ? `Resets ${new Date(a.usage.resets_at * 1000).toLocaleTimeString()}` : undefined}>
            <div style={{ minWidth: 180 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                <span style={{ color: 'var(--color-text-1)' }}>{used.toLocaleString()} / {q.toLocaleString()}</span>
                <span style={caption}>{Math.round(pct)}%</span>
              </div>
              <Progress percent={pct} showText={false} size="small"
                status={pct >= 100 ? 'error' : pct >= 80 ? 'warning' : 'normal'} />
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: <span hidden>Actions</span>, dataIndex: 'actions', width: 64, align: 'right',
      render: (_: unknown, a: Agent) => (
        <RowMenu label={a.agent} actions={[
          { key: 'forget', label: 'Forget every memory', icon: <Trash size={14} />, danger: true, disabled: memories(a) === 0,
            onClick: () => setConfirm({ agent: a.agent, label: `every memory ${a.agent} holds` }) },
        ]} />
      ),
    },
  ];

  return (
    <Page title="Agents" icon={<Bot size={22} />}
      description="Every agent seen calling this gateway, how much of its daily token quota is left, and what it remembers for each user.">
      {view.error && <Alert type="error" content={view.error} />}
      <Grid.Row gutter={[16, 16]}>
        <Grid.Col xs={24} sm={12} lg={6}><Stat label="Agents seen" value={figure(agents.length)} icon={<Bot size={22} />} /></Grid.Col>
        <Grid.Col xs={24} sm={12} lg={6}>
          <Stat label="Memories held" value={figure(agents.reduce((n, a) => n + memories(a), 0))} icon={<MessageSquare size={22} />} />
        </Grid.Col>
        <Grid.Col xs={24} sm={12} lg={6}><Stat label="Users remembered" value={figure(users.size)} icon={<Users size={22} />} /></Grid.Col>
        <Grid.Col xs={24} sm={12} lg={6}>
          <Stat label="Daily quota per agent" value={figure(quota ? `${quota.toLocaleString()} tokens` : 'None')} icon={<Gauge size={22} />} />
        </Grid.Col>
      </Grid.Row>
      {data && (
        <Alert type="info" showIcon
          content={<>
            Memories belong to {data.memory_scope === 'user' ? 'the user, shared by all of their agents' : 'one agent acting for one user'}
            {data.memory_ttl_days ? `, and are forgotten after ${data.memory_ttl_days} days untouched` : ', and are kept until forgotten'}.
          </>}
          action={<Button size="mini" type="text" onClick={() => go('runtime')}>Change on Runtime</Button>} />
      )}
      <ListShell state={{ loading: !data && !view.error, error: undefined, count: agents.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search agents or users" onRefresh={view.refresh}
        empty={{ illustration: <Bot size={48} />, title: 'No agents yet',
          description: 'Agents appear here once they call the gateway or remember something.' }}>
        <Card bordered bodyStyle={{ padding: 0 }}>
          <Table rowKey="agent" columns={columns} {...list.tableProps} border={false}
            expandedRowRender={(a: Agent) => (a.owners.length ? <MemoryList agent={a} onForget={forget} onConfirm={setConfirm} /> : null)}
            expandProps={{ rowExpandable: (a: Agent) => a.owners.length > 0 }} />
        </Card>
      </ListShell>

      <Modal visible={!!confirm} onCancel={() => setConfirm(null)} title="Forget memories?"
        style={{ width: 444, maxWidth: 'calc(100vw - 32px)' }}
        footer={(
          <>
            <Button type="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button type="primary" status="danger" onClick={() => confirm && forget(confirm)}>Forget</Button>
          </>
        )}>
        <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
          This permanently forgets {confirm?.label}. The agent cannot recall them again.
        </Typography.Paragraph>
      </Modal>
      {element}
    </Page>
  );
}

function MemoryList({ agent, onForget, onConfirm }: {
  agent: Agent; onForget: (f: Forget) => void; onConfirm: (f: Forget) => void;
}) {
  return (
    <div className="cx-stack" style={{ gap: 16, padding: '8px 8px 8px 44px' }}>
      {agent.owners.map((o) => (
        <div key={o.user ?? '-'} className="cx-memory-group">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Users size={14} style={{ color: 'var(--color-text-3)' }} />
              <Typography.Text bold>{o.user ? `For ${o.user}` : 'Acting alone'}</Typography.Text>
              <Tag size="small" bordered>{o.memories.length} {o.memories.length === 1 ? 'memory' : 'memories'}</Tag>
            </div>
            <Button size="mini" type="text" status="danger"
              onClick={() => onConfirm({ agent: agent.agent, user: o.user, label: `what ${agent.agent} remembers for ${o.user ?? 'itself'}` })}>
              Forget these
            </Button>
          </div>
          {o.memories.map((m) => (
            <div key={m.memory_id} className="cx-memory">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ whiteSpace: 'pre-wrap', color: 'var(--color-text-1)' }}>{m.content}</div>
                <Meta style={{ ...caption, marginTop: 4 }} items={[relativeTime(m.last_updated), `Importance ${m.importance.toFixed(2)}`]} />
              </div>
              <Tooltip content="Forget this memory">
                <Button type="text" size="small" shape="circle" aria-label="Forget this memory" icon={<Trash size={16} />}
                  onClick={() => onForget({ memory_id: m.memory_id, label: '' })} />
              </Tooltip>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
