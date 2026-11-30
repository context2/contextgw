// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Divider, Skeleton, Tooltip, Typography,
} from '@arco-design/web-react';
import { Copy, Globe, LogOut, MonitorCog, Settings as Cog } from '../icons';
import { Fragment, type ReactNode, Children, useState } from 'react';
import { type Health, session, useApi } from '../api';
import { Accent, IconTile, Page } from '../ui';
import { StatusBadge } from '../ui/status';
import { TokensSection } from './Tokens';

export default function Settings() {
  const health = useApi<Health>('/health');
  const h = health.data;
  const origin = window.location.origin;

  return (
    <Page title="Settings" icon={<Cog size={22} />} description="This gateway's status, where to reach it, and how this console behaves.">
      {health.error && <Alert type="error" content={health.error} />}

      <Section icon={<Globe size={20} />} title="General" description="This gateway's status and where to reach it.">
        {!h ? <Loading rows={5} /> : (
          <Rows>
            <Row label="Status">
              <StatusBadge tone={h.status === 'ok' ? 'success' : 'warning'}>{h.status === 'ok' ? 'Healthy' : h.status}</StatusBadge>
            </Row>
            <Row label="Version" hint="set by the release"><Code value={h.version} /></Row>
            <Row label="Console address"><Code value={`${origin}/console`} copy /></Row>
            <Row label="API base URL"><Code value={`${origin}/cx/v1`} copy /></Row>
            <Row label="MCP endpoint"><Code value={`${origin}/mcp`} copy /></Row>
          </Rows>
        )}
      </Section>

      <TokensSection />

      <Section icon={<MonitorCog size={20} />} title="Console" description="How this console behaves in your browser."
        action={<Button type="outline" size="small" icon={<LogOut size={16} />} onClick={session.signOut}>Sign out</Button>}>
        <Rows>
          <Row label="Signed in as"><Typography.Text>{session.claims().sub ?? 'Administrator'}</Typography.Text></Row>
          <Row label="Token" hint="kept for this tab only"><Typography.Text>Session storage</Typography.Text></Row>
        </Rows>
      </Section>
    </Page>
  );
}

function Section(props: { icon: ReactNode; title: string; description: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card bordered style={{ height: '100%' }} bodyStyle={{ padding: '20px 24px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', marginBottom: 8 }}>
        <IconTile>{props.icon}</IconTile>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Typography.Title heading={6} style={{ margin: 0 }}>{props.title}</Typography.Title>
          <Typography.Text type="secondary">{props.description}</Typography.Text>
        </div>
        {props.action}
      </div>
      {props.children}
    </Card>
  );
}

function Loading({ rows }: { rows: number }) {
  return <div style={{ padding: '8px 0' }}><Skeleton animation text={{ rows, width: Array(rows).fill('100%') }} /></div>;
}

function Rows({ children }: { children: ReactNode }) {
  return (
    <div>
      {Children.toArray(children).map((child, i) => (
        <Fragment key={i}>{i > 0 && <Divider style={{ margin: 0 }} />}{child}</Fragment>
      ))}
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 24px', padding: '14px 0', alignItems: 'center',
      justifyContent: 'space-between' }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 500, color: 'var(--color-text-1)' }}>{label}</div>
        {hint && <div style={{ fontSize: 12, color: 'var(--color-text-3)' }}>{hint}</div>}
      </div>
      <div style={{ minWidth: 0, textAlign: 'right' }}>{children}</div>
    </div>
  );
}

function Code({ value, copy }: { value: string; copy?: boolean }) {
  const [copied, setCopied] = useState(false);
  const write = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
    }
  };
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
      <span style={{ fontFamily: 'var(--cx-mono)', wordBreak: 'break-all', color: 'var(--color-text-1)' }}>{value}</span>
      {copy && (
        <Tooltip content={copied ? 'Copied' : 'Copy'} position="top">
          <Button type="text" size="small" shape="circle" aria-label={`Copy ${value}`} onClick={write}
            icon={<Accent><Copy size={16} /></Accent>} />
        </Tooltip>
      )}
    </div>
  );
}
