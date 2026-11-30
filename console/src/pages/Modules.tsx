// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Divider, Grid, Pagination, Progress, Select, Tag, Tooltip,
} from '@arco-design/web-react';
import { BadgeCheck, Check, CircleCheck, Copy, Download, Package } from '../icons';
import { type CSSProperties, useState } from 'react';
import { api, type Modules as View, useApi } from '../api';
import { Accent, IconTile, ListShell, Stat, useListing, useNotice } from '../ui';
import { useCopy } from '../ui/copy';
import { ConfirmDialog, partName, StatusChip } from './Marketplace';

type Extra = View['extras'][number];

const STATUS = (m: { active: boolean; installed: boolean }) => (m.active && !m.installed ? 'needed'
  : m.active ? 'active' : m.installed ? 'installed' : 'missing');
const OFF = 'Installing from the console is turned off on this gateway';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const SECONDARY: CSSProperties = { fontSize: 14, color: 'var(--color-text-2)', margin: 0 };
const CAPTION: CSSProperties = { fontSize: 12, color: 'var(--color-text-3)' };
const outdated = (x: Extra) => !!x.latest && !!x.version && x.latest !== x.version;

export function ModulesPanel() {
  const view = useApi<View>('/admin/console/modules');
  const [installing, setInstalling] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Extra | null>(null);
  const [status, setStatus] = useState('all');
  const { notify, element } = useNotice();

  const install = async (extra: Extra) => {
    setInstalling(extra.name);
    const version = extra.latest ?? undefined;
    await notify(api('/admin/console/modules/install', 'POST', { extra: extra.name, version }),
      `Installed the ${extra.name} module${version ? ` ${version}` : ''}`);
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
    <div className="cx-stack">
      <Grid.Row gutter={[16, 16]}>
        <Grid.Col xs={24} sm={8}>
          <Stat label="Modules available" value={figure(all.length)} icon={<Package size={22} />} />
        </Grid.Col>
        <Grid.Col xs={24} sm={8}>
          <Stat label="Installed" value={figure(all.filter((x) => x.installed).length)} icon={<Download size={22} />} />
        </Grid.Col>
        <Grid.Col xs={24} sm={8}>
          <Stat label="In use" value={figure(all.filter((x) => x.active).length)} icon={<BadgeCheck size={22} />} />
        </Grid.Col>
      </Grid.Row>
      {view.data && !view.data.install_enabled && (
        <Alert type="info" content={<>
          Installing from the console is turned off on this gateway. Modules can still be installed on the server with
          <code> pip install "cx[name]"</code>.
        </>} />
      )}
      {view.data?.marketplace && (
        <span style={CAPTION}>
          Modules install from the marketplace at <span style={{ fontFamily: MONO }}>{view.data.marketplace}</span>,
          each checked against its published sha256.
        </span>
      )}
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search modules" onRefresh={view.refresh}
        empty={{ illustration: <Package size={64} />, title: 'No optional modules', description: 'This build declares no extras.' }}
        toolbar={
          <Select value={status} onChange={(value: string) => setStatus(value)} aria-label="Status" style={{ width: 210 }}>
            <Select.Option value="all">Any status</Select.Option>
            <Select.Option value="active">In use</Select.Option>
            <Select.Option value="installed">Installed</Select.Option>
            <Select.Option value="missing">Not installed</Select.Option>
            <Select.Option value="needed">Needed, not installed</Select.Option>
          </Select>
        }>
        <Grid.Row gutter={[16, 16]}>
          {list.rows.map((x) => (
            <Grid.Col key={x.name} xs={24} md={12} lg={8}>
              <ModuleCard extra={x} canInstall={canInstall} installing={installing === x.name}
                busy={!!installing} onInstall={() => setConfirm(x)} />
            </Grid.Col>
          ))}
        </Grid.Row>
        {list.tableProps.pagination && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}><Pagination {...list.tableProps.pagination} /></div>
        )}
      </ListShell>
      <ConfirmDialog open={!!confirm}
        title={`${confirm && outdated(confirm) ? 'Update' : 'Install'} the ${confirm?.name} module${confirm?.latest ? ` to ${confirm.latest}` : ''}?`}
        text="CXT2 runs pip install on the gateway server. It can take a minute, and the packages stay installed."
        confirm={confirm && outdated(confirm) ? 'Update' : 'Install'} onClose={() => setConfirm(null)}
        onConfirm={() => confirm && install(confirm)} />
      {element}
    </div>
  );
}

function Part({ id }: { id: string }) {
  const [kind, name] = id.includes(':') ? id.split(':', 2) : ['', id];
  const tag = <Tag size="small" bordered>{partName(name.trim())}</Tag>;
  return kind ? <Tooltip content={`${kind.charAt(0).toUpperCase()}${kind.slice(1)}`}>{tag}</Tooltip> : tag;
}

function ModuleCard(props: { extra: Extra; canInstall: boolean; busy: boolean; installing: boolean; onInstall: () => void }) {
  const x = props.extra;
  const command = `pip install "cx[${x.name}]"`;
  const [copied, copy] = useCopy();
  return (
    <Card bordered style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
      bodyStyle={{ padding: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: 20, flex: 1, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <IconTile size={40}><Package size={20} /></IconTile>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.3, color: 'var(--color-text-1)' }}>{x.title}</h3>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
              <StatusChip active={x.active} installed={x.installed} />
              <span style={{ ...CAPTION, fontFamily: MONO }}>{x.name}{x.version ? ` ${x.version}` : ''}</span>
            </div>
          </div>
        </div>
        <p style={SECONDARY}>{x.description}</p>
        {x.enables.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ ...CAPTION, textTransform: 'uppercase', letterSpacing: '0.08em', lineHeight: 1.5 }}>Adds</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {x.enables.map((part) => <Part key={part} id={part} />)}
            </div>
          </div>
        )}
        <span style={{ ...CAPTION, marginTop: 'auto', wordBreak: 'break-word' }}>
          Packages: <span style={{ fontFamily: MONO }}>{x.packages.join(', ')}</span>
        </span>
      </div>
      {props.installing ? (
        <div role="progressbar" aria-label={`Installing the ${x.name} module`} style={{ padding: '0 20px', lineHeight: 0 }}>
          <Progress percent={100} animation showText={false} size="small" />
        </div>
      ) : <Divider style={{ margin: 0 }} />}
      <div style={{ display: 'flex', gap: 12, padding: '10px 20px', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 }}>
        {x.installed && outdated(x) && props.canInstall ? (
          <>
            <span style={SECONDARY}>{x.latest} is available</span>
            <Button type="outline" size="small" icon={<Download size={14} />} loading={props.installing}
              disabled={props.busy && !props.installing} onClick={props.onInstall}>
              Update
            </Button>
          </>
        ) : x.installed ? (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Accent><CircleCheck size={16} /></Accent>
            <span style={SECONDARY}>
              {x.active ? 'In use by this gateway' : 'Installed, not in use yet'}
            </span>
          </div>
        ) : props.canInstall ? (
          <>
            <span style={SECONDARY}>
              {x.active ? 'This gateway needs it' : 'Not installed'}
            </span>
            <Button type="primary" size="small" icon={<Download size={14} />} loading={props.installing}
              disabled={props.busy && !props.installing} onClick={props.onInstall}>
              Install
            </Button>
          </>
        ) : (
          <>
            <span style={{ ...CAPTION, fontFamily: MONO, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
              title={`${OFF}. Install it on the server with: ${command}`}>
              {command}
            </span>
            <Tooltip content={copied ? 'Copied' : 'Copy the install command'}>
              <Button size="small" type="text" aria-label="Copy the install command" onClick={() => copy(command)}
                icon={copied ? <Check size={16} /> : <Copy size={16} />} />
            </Tooltip>
          </>
        )}
      </div>
    </Card>
  );
}
