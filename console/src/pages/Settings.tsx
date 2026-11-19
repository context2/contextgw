// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Settings, on the same full-width page frame as every other page: a card per section, and label and value rows
// split by rules inside it.
import {
  Alert, Box, Button, Chip, Divider, Form, IconButton, Skeleton, Stack, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import { Copy, Globe, LogOut, MonitorCog, Settings as Cog } from '@wso2/oxygen-ui-icons-react';
import { type ReactNode, useState } from 'react';
import { type Health, session, useApi } from '../api';
import { Accent, IconTile, Page } from '../ui';

export default function Settings() {
  const health = useApi<Health>('/health');
  const h = health.data;
  const origin = window.location.origin;

  return (
    <Page title="Settings" icon={<Cog size={22} />} description="This gateway's status, where to reach it, and how this console behaves.">
      {health.error && <Alert severity="error">{health.error}</Alert>}

      <Section icon={<Globe size={20} />} title="General" description="This gateway's status and where to reach it.">
        {!h ? <Loading rows={5} /> : (
          <Rows>
            <Row label="Status">
              <Chip size="small" color={h.status === 'ok' ? 'success' : 'warning'} label={h.status === 'ok' ? 'Healthy' : h.status} />
            </Row>
            <Row label="Version" hint="set by the release"><Code value={h.version} /></Row>
            <Row label="Console address"><Code value={`${origin}/console`} copy /></Row>
            <Row label="API base URL"><Code value={`${origin}/cx/v1`} copy /></Row>
            <Row label="MCP endpoint"><Code value={`${origin}/mcp`} copy /></Row>
          </Rows>
        )}
      </Section>

      <Section icon={<MonitorCog size={20} />} title="Console" description="How this console behaves in your browser."
        action={<Button variant="outlined" size="small" startIcon={<LogOut size={16} />} onClick={session.signOut}>Sign out</Button>}>
        <Rows>
          <Row label="Signed in as"><Typography variant="body2">Administrator</Typography></Row>
          <Row label="Token" hint="kept for this tab only"><Typography variant="body2">Session storage</Typography></Row>
        </Rows>
      </Section>
    </Page>
  );
}

function Section(props: { icon: ReactNode; title: string; description: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ height: '100%', '& > *': { height: '100%' } }}>{/* side-by-side cards match heights */}
    <Form.Section>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 1 }}>
        <IconTile>{props.icon}</IconTile>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Form.Subheader>{props.title}</Form.Subheader>
          <Typography variant="body2" color="text.secondary">{props.description}</Typography>
        </Box>
        {props.action}
      </Stack>
      {props.children}
    </Form.Section>
    </Box>
  );
}

function Loading({ rows }: { rows: number }) {
  return <Stack spacing={1} sx={{ py: 1 }}>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} height={40} />)}</Stack>;
}

function Rows({ children }: { children: ReactNode }) {
  return <Stack divider={<Divider />}>{children}</Stack>;
}

/** A label on the left (with an optional note under it) and its value on the right. */
function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 0.75, sm: 3 }}
      sx={{ py: 1.75, alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 500 }}>{label}</Typography>
        {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
      </Box>
      <Box sx={{ minWidth: 0, textAlign: { sm: 'right' } }}>{children}</Box>
    </Stack>
  );
}

/** A value in monospace, with a copy button when it is worth pasting somewhere. */
function Code({ value, copy }: { value: string; copy?: boolean }) {
  const [copied, setCopied] = useState(false);
  const write = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the value is still selectable
    }
  };
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', justifyContent: { sm: 'flex-end' } }}>
      <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{value}</Typography>
      {copy && (
        <Tooltip title={copied ? 'Copied' : 'Copy'} placement="top" arrow>
          <IconButton size="small" aria-label={`Copy ${value}`} onClick={write}>
            <Accent><Copy size={16} /></Accent>
          </IconButton>
        </Tooltip>
      )}
    </Stack>
  );
}
