// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Card, Divider, Grid, Skeleton, Space, Typography } from '@arco-design/web-react';
import { ArrowRight, Boxes, Database, ScrollText, ShieldCheck, Store } from '../icons';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { type AuditRecord, type Guardrails, type Modules, type Status, useApi, useLive } from '../api';
import { IconTile, ACCENT, tint, Accent, TimeAgo, useGo, useTitle } from '../ui';

export default function Overview() {
  const status = useApi<Status>('/admin/status');
  const guardrails = useApi<Guardrails>('/admin/console/guardrails');
  const modules = useApi<Modules>('/admin/console/modules');
  const audit = useApi<{ records: AuditRecord[] }>('/admin/audit?limit=5');
  const go = useGo();
  useTitle('Overview');
  useLive(() => {
    status.refresh();
    audit.refresh();
  });
  const spaces = status.data?.spaces ?? [];

  return (
    <div className="cx-page">
      <Space direction="vertical" size={32} style={{ width: '100%' }}>
        <div>
          <Typography.Title heading={3} style={{ margin: 0, fontWeight: 600 }}>
            Hello, <span style={{ color: ACCENT }}>admin</span>
          </Typography.Title>
          <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0' }}>
            Serve permission-aware, cited context to your agents over MCP, REST or A2A, directly or behind any AI gateway.
          </Typography.Paragraph>
        </div>

        <Grid.Row gutter={[16, 16]}>
          <Grid.Col xs={24} md={12} xl={6}>
            <ResourceCard icon={<Database size={26} />} title="Spaces" count={status.data?.spaces.length}
              description="Collections your agents search, each with its own access rules and versions."
              action="Manage spaces" onClick={() => go('spaces')} />
          </Grid.Col>
          <Grid.Col xs={24} md={12} xl={6}>
            <ResourceCard icon={<ShieldCheck size={26} />} title="Guardrails" count={guardrails.data?.active.length}
              description="Checks every response passes through before an agent sees it."
              action="Configure guardrails" onClick={() => go('guardrails')} />
          </Grid.Col>
          <Grid.Col xs={24} md={12} xl={6}>
            <ResourceCard icon={<Boxes size={26} />} title="Modules"
              count={modules.data?.extras.filter((x) => x.installed).length}
              description="Providers, models and extensions installed on this gateway."
              action="Browse modules" onClick={() => go('marketplace', 'modules')} />
          </Grid.Col>
          <Grid.Col xs={24} md={12} xl={6}>
            <ResourceCard icon={<Store size={26} />} title="Marketplace" count={modules.data?.modules.length}
              description="Every store, connector, parser, guardrail, model and extension CX can run."
              action="Open the marketplace" onClick={() => go('marketplace')} />
          </Grid.Col>
        </Grid.Row>

        <Grid.Row gutter={[16, 16]}>
          <Grid.Col xs={24} lg={12}>
            <ListCard title="Spaces" count={status.data?.spaces.length} loading={status.loading} error={status.error}
              empty="No spaces are configured." footer="All Spaces" onFooter={() => go('spaces')}>
              {spaces.slice(0, 4).map((space) => (
                <Row key={space.space_id} icon={<Database size={20} />} title={space.name ?? space.space_id}
                  subtitle={`${space.document_count} documents`} time={space.last_sync?.synced_at}
                  onClick={() => go('spaces', space.space_id)} />
              ))}
            </ListCard>
          </Grid.Col>
          <Grid.Col xs={24} lg={12}>
            <ListCard title="Recent Activity" loading={audit.loading} error={audit.error}
              empty="Nothing has happened yet." footer="Audit Log" onFooter={() => go('audit')}>
              {(audit.data?.records ?? []).map((record) => (
                <Row key={record.request_id} icon={<ScrollText size={20} />}
                  title={`${record.agent} called ${record.op}`}
                  subtitle={record.error ? `Failed with ${record.error.replaceAll("_", " ")}` : record.spaces.join(', ') || 'No spaces touched'}
                  time={record.ts} />
              ))}
            </ListCard>
          </Grid.Col>
        </Grid.Row>
      </Space>
    </div>
  );
}

const cardStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%' };
const cardBody: CSSProperties = { padding: 0, display: 'flex', flexDirection: 'column', flex: 1 };

function ResourceCard(props: {
  icon: ReactNode; title: string; count?: number; description: string; action: string; onClick: () => void;
}) {
  return (
    <Card bordered style={{ ...cardStyle, minHeight: 170 }} bodyStyle={cardBody}>
      <div style={{ display: 'flex', gap: 16, padding: 20, flex: 1 }}>
        <IconTile size={52}>{props.icon}</IconTile>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
            <Typography.Title heading={6} style={{ margin: 0, fontWeight: 600 }}>{props.title}</Typography.Title>
            <Divider type="vertical" style={{ margin: 0 }} />
            {props.count === undefined ? <Skeleton animation text={{ rows: 1, width: 20 }} style={{ width: 20 }} />
              : <Typography.Text type="secondary">{props.count}</Typography.Text>}
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 14 }}>{props.description}</Typography.Text>
        </div>
      </div>
      <Footer label={props.action} onClick={props.onClick} />
    </Card>
  );
}

function ListCard(props: {
  title: string; count?: number; loading: boolean; error?: string; empty: string; footer: string; onFooter: () => void;
  children: ReactNode[];
}) {
  return (
    <Card bordered style={{ ...cardStyle, minHeight: 360 }} bodyStyle={cardBody}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 20px' }}>
        <Typography.Title heading={5} style={{ margin: 0, fontWeight: 600 }}>{props.title}</Typography.Title>
        {props.count !== undefined && (
          <>
            <Divider type="vertical" style={{ margin: 0 }} />
            <Typography.Text type="secondary">{props.count}</Typography.Text>
          </>
        )}
      </div>
      <Divider style={{ margin: 0 }} />
      {props.error ? (
        <div style={{ padding: 16 }}><Alert type="error" content={props.error} /></div>
      ) : props.loading ? (
        <div style={{ padding: 20 }}><Skeleton animation text={{ rows: 3, width: '100%' }} /></div>
      ) : props.children.length === 0 ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 0', flex: 1 }}>
          <Typography.Text type="secondary" style={{ fontSize: 14 }}>{props.empty}</Typography.Text>
        </div>
      ) : (
        props.children
      )}
      <div style={{ marginTop: 'auto' }}>
        <Footer label={props.footer} onClick={props.onFooter} end />
      </div>
    </Card>
  );
}

function Row(props: {
  icon: ReactNode; title: string; subtitle: string; time?: string | null; onClick?: () => void;
}) {
  const [hover, setHover] = useState(false);
  const content = (
    <>
      <IconTile>{props.icon}</IconTile>
      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <Typography.Text bold ellipsis style={{ display: 'block', margin: 0 }}>{props.title}</Typography.Text>
        <Typography.Text type="secondary" ellipsis style={{ display: 'block', fontSize: 12, margin: 0 }}>{props.subtitle}</Typography.Text>
      </div>
      <div style={{ color: 'var(--color-text-2)', flexShrink: 0 }}>
        <TimeAgo iso={props.time} />
      </div>
    </>
  );
  const style: CSSProperties = { display: 'flex', alignItems: 'center', gap: 16, padding: '12px 20px', width: '100%', boxSizing: 'border-box' };
  return props.onClick ? (
    <button type="button" onClick={props.onClick} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      style={{ ...style, justifyContent: 'flex-start', border: 0, font: 'inherit', color: 'inherit', cursor: 'pointer',
        background: hover ? 'var(--color-fill-2)' : 'transparent' }}>
      {content}
    </button>
  ) : <div style={style}>{content}</div>;
}

function Footer({ label, onClick, end }: { label: string; onClick: () => void; end?: boolean }) {
  const [hover, setHover] = useState(false);
  return (
    <>
      <Divider style={{ margin: 0 }} />
      <button type="button" onClick={onClick} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, justifyContent: end ? 'flex-end' : 'space-between',
          padding: '12px 20px', width: '100%', boxSizing: 'border-box', border: 0, background: hover ? tint(0.06) : 'transparent',
          color: ACCENT, cursor: 'pointer', font: 'inherit', fontWeight: 500,
        }}>
        <span>{label}</span>
        <Accent><ArrowRight size={16} /></Accent>
      </button>
    </>
  );
}
