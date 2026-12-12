// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Group, Text } from '@mantine/core';
import { LogOut } from '../icons';
import type { ReactNode } from 'react';
import { type Health, session, useApi } from '../api';
import { CopyButton, ErrorBlock, Page, Section } from '../ui';
import { StatusBadge } from '../ui/status';
import { TokensSection } from './Tokens';
import { Loading } from '../ui/Loading';
import MyTokens from './me/MyTokens';

export default function Settings() {
  const admin = session.claims().admin !== false;
  const health = useApi<Health>(admin ? '/health' : null);
  const h = health.data;
  const origin = window.location.origin;

  return (
    <Page title="Settings" description={admin ? 'Gateway status, endpoints, tokens and your session.' : 'Your tokens and your session.'}>
      {health.error && <ErrorBlock error={health.error} />}

      {admin && <Section title="Gateway">
        {!h ? <Loading compact /> : (
          <div className="rows">
            <Row label="Status">
              <StatusBadge tone={h.status === 'ok' ? 'success' : 'warning'}>{h.status === 'ok' ? 'Healthy' : h.status}</StatusBadge>
            </Row>
            <Row label="Version"><span className="mono">{h.version}</span></Row>
            <Row label="Console"><Value value={`${origin}/console`} /></Row>
            <Row label="REST API"><Value value={`${origin}/cx/v1`} /></Row>
            <Row label="MCP"><Value value={`${origin}/mcp`} /></Row>
          </div>
        )}
      </Section>}

      {admin && <TokensSection />}

      <MyTokens />

      <Section title="Session"
        actions={<Button variant="default" leftSection={<LogOut size={13} />} onClick={session.signOut}>Sign out</Button>}>
        <div className="rows">
          <Row label="Signed in as">{session.claims().email ?? session.claims().sub ?? 'Administrator'}</Row>
          <Row label="Token storage" hint="Cleared when this tab closes">Session storage</Row>
        </div>
      </Section>
    </Page>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <Group justify="space-between" wrap="wrap" gap="xs" className="row">
      <div>
        <Text size="sm" fw={500}>{label}</Text>
        {hint && <Text size="xs" c="dimmed">{hint}</Text>}
      </div>
      <Text size="sm" component="div">{children}</Text>
    </Group>
  );
}

function Value({ value }: { value: string }) {
  return <Group gap={4} wrap="nowrap"><span className="mono" style={{ wordBreak: 'break-all' }}>{value}</span><CopyButton value={value} /></Group>;
}
