// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Optional modules (pip extras) as searchable cards that say what each one enables, with install and feedback.
// Single parts live in the Marketplace, laid out the same way.
import {
  Alert, Box, Button, Card, Chip, Divider, IconButton, LinearProgress, MenuItem, Stack, TextField, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import { BadgeCheck, Boxes, Check, CircleCheck, Copy, Download, Package } from '@wso2/oxygen-ui-icons-react';
import { useState } from 'react';
import { api, type Modules as View, useApi } from '../api';
import { Accent, IconTile, ListShell, Page, Stat, useGo, useListing, useNotice } from '../ui';
import { ConfirmDialog, partName, StatusChip } from './Marketplace';

type Extra = View['extras'][number];

const STATUS = (m: { active: boolean; installed: boolean }) => (m.active && !m.installed ? 'needed'
  : m.active ? 'active' : m.installed ? 'installed' : 'missing');
const OFF = 'Installing from the console is turned off on this gateway';

export default function Modules() {
  const view = useApi<View>('/admin/console/modules');
  const [installing, setInstalling] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Extra | null>(null);
  const [status, setStatus] = useState('all');
  const { notify, element } = useNotice();
  const go = useGo();

  const install = async (extra: string) => {
    setInstalling(extra);
    await notify(api('/admin/console/modules/install', 'POST', { extra }), `Installed the ${extra} module`);
    setInstalling(null);
    view.reload();
  };

  const all = view.data?.extras ?? [];
  const extras = all.filter((x) => status === 'all' || STATUS(x) === status || (status === 'installed' && x.active));
  const list = useListing(extras, {
    search: (x) => [x.name, x.title, x.description, ...x.enables, ...x.packages],
    sorts: { name: (x) => x.title.toLowerCase(), status: (x) => `${STATUS(x) === 'needed' ? 0 : x.active ? 1 : x.installed ? 2 : 3}${x.title.toLowerCase()}` },
    sort: ['status', 'asc'],
    pageSizes: [6, 12, 24],
  });
  const figure = (n: number) => (view.data ? n : '—');
  const canInstall = !!view.data?.install_enabled;

  return (
    <Page title="Modules" icon={<Boxes size={22} />}
      description="Optional bundles that add stores, connectors, guardrails, models and extensions to CX. Each one is a pip extra.">
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' } }}>
        <Stat label="Modules available" value={figure(all.length)} icon={<Package size={22} />} />
        <Stat label="Installed" value={figure(all.filter((x) => x.installed).length)} icon={<Download size={22} />} />
        <Stat label="In use" value={figure(all.filter((x) => x.active).length)} icon={<BadgeCheck size={22} />} />
      </Box>
      {view.data && !view.data.install_enabled && (
        <Alert severity="info">
          Installing from the console is turned off on this gateway. Modules can still be installed on the server with
          <code> pip install "context-gateway[name]"</code>.
        </Alert>
      )}
      {installing && <LinearProgress aria-label={`Installing the ${installing} module`} />}
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search modules"
        empty={{ illustration: <Package size={64} />, title: 'No optional modules', description: 'This build declares no extras.' }}
        toolbar={
          <TextField select size="small" value={status} onChange={(e) => setStatus(e.target.value)}
            slotProps={{ htmlInput: { 'aria-label': 'Status' } }} sx={{ minWidth: 190 }}>
            <MenuItem value="all">Any status</MenuItem>
            <MenuItem value="active">In use</MenuItem>
            <MenuItem value="installed">Installed</MenuItem>
            <MenuItem value="missing">Not installed</MenuItem>
            <MenuItem value="needed">Needed, not installed</MenuItem>
          </TextField>
        }>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' } }}>
          {list.rows.map((x) => (
            <ModuleCard key={x.name} extra={x} canInstall={canInstall} installing={installing === x.name}
              busy={!!installing} onInstall={() => setConfirm(x)} />
          ))}
        </Box>
        {list.pagination}
      </ListShell>
      <Alert severity="info" action={<Button size="small" onClick={() => go('marketplace')}>Open marketplace</Button>}>
        Every individual store, connector, parser, guardrail, model and extension is in the Marketplace.
      </Alert>
      <ConfirmDialog open={!!confirm} title={`Install the ${confirm?.name} module?`}
        text="CX runs pip install on the gateway server. It can take a minute, and the packages stay installed."
        confirm="Install" onClose={() => setConfirm(null)} onConfirm={() => confirm && install(confirm.name)} />
      {element}
    </Page>
  );
}

/** "parser:docling" as "Docling", with its kind as a tooltip: the card already says what kind of module it is. */
function Part({ id }: { id: string }) {
  const [kind, name] = id.includes(':') ? id.split(':', 2) : ['', id];
  return (
    <Tooltip title={kind ? `${kind.charAt(0).toUpperCase()}${kind.slice(1)}` : ''}>
      <Chip size="small" variant="outlined" label={partName(name.trim())} />
    </Tooltip>
  );
}

function ModuleCard(props: { extra: Extra; canInstall: boolean; busy: boolean; installing: boolean; onInstall: () => void }) {
  const x = props.extra;
  const command = `pip install "context-gateway[${x.name}]"`;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the command is still selectable
    }
  };
  return (
    <Card variant="outlined" sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Stack spacing={2} sx={{ p: 2.5, flex: 1 }}>
        <Stack direction="row" spacing={1.75} sx={{ alignItems: 'center' }}>
          <IconTile size={40}><Package size={20} /></IconTile>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600, lineHeight: 1.3 }}>{x.title}</Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5 }}>
              <StatusChip active={x.active} installed={x.installed} />
              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{x.name}</Typography>
            </Stack>
          </Box>
        </Stack>
        <Typography variant="body2" color="text.secondary">{x.description}</Typography>
        {x.enables.length > 0 && (
          <Stack spacing={0.75}>
            <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.5 }}>Adds</Typography>
            <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap' }}>
              {x.enables.map((part) => <Part key={part} id={part} />)}
            </Stack>
          </Stack>
        )}
        <Typography variant="caption" color="text.secondary" sx={{ mt: 'auto !important', wordBreak: 'break-word' }}>
          Packages: <Box component="span" sx={{ fontFamily: 'monospace' }}>{x.packages.join(', ')}</Box>
        </Typography>
      </Stack>
      <Divider />
      <Stack direction="row" spacing={1.5} sx={{ px: 2.5, py: 1.25, alignItems: 'center', justifyContent: 'space-between', minHeight: 56 }}>
        {x.installed ? (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Accent><CircleCheck size={16} /></Accent>
            <Typography variant="body2" color="text.secondary">
              {x.active ? 'In use by this gateway' : 'Installed, not in use yet'}
            </Typography>
          </Stack>
        ) : props.canInstall ? (
          <>
            <Typography variant="body2" color="text.secondary">
              {x.active ? 'This gateway needs it' : 'Not installed'}
            </Typography>
            <Button variant="contained" size="small" startIcon={<Download size={14} />} loading={props.installing}
              disabled={props.busy} onClick={props.onInstall}>
              Install
            </Button>
          </>
        ) : (
          <>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ fontFamily: 'monospace', minWidth: 0 }}
              title={`${OFF}. Install it on the server with: ${command}`}>
              {command}
            </Typography>
            <Tooltip title={copied ? 'Copied' : 'Copy the install command'}>
              <IconButton size="small" aria-label="Copy the install command" onClick={copy}>
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </IconButton>
            </Tooltip>
          </>
        )}
      </Stack>
    </Card>
  );
}
