// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Button, Code, Group, Progress, Select, Stack, Text, Tooltip } from '@mantine/core';
import { Download, Package } from '../icons';
import { useState } from 'react';
import { api, type Modules as View, useApi } from '../api';
import { type Column, Confirm, type ConfirmState, CopyButton, DataTable, ListShell, notify, useListing } from '../ui';
import { displayName } from '../ui/names';
import { STATUS_FILTER, StatusChip, statusOf } from './Marketplace';

type Extra = View['extras'][number];
const outdated = (x: Extra) => !!x.latest && !!x.version && x.latest !== x.version;

export function ModulesPanel() {
  const view = useApi<View>('/admin/console/modules');
  const [installing, setInstalling] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [status, setStatus] = useState('all');

  const install = (extra: Extra) => {
    const update = extra.installed && outdated(extra);
    setConfirm({
      title: `${update ? 'Update' : 'Install'} the ${extra.name} module${extra.latest ? ` ${extra.latest}` : ''}?`,
      label: update ? 'Update' : 'Install',
      body: 'CXT2 runs pip install on the gateway server. It can take a minute, and the packages stay installed.',
      run: async () => {
        setInstalling(extra.name);
        const version = extra.latest ?? undefined;
        await notify(api('/admin/console/modules/install', 'POST', { extra: extra.name, version }),
          `Installed the ${extra.name} module${version ? ` ${version}` : ''}`);
        setInstalling(null);
        view.reload();
      },
    });
  };

  const all = view.data?.extras ?? [];
  const extras = all.filter((x) => status === 'all' || statusOf(x) === status || (status === 'installed' && x.active));
  const list = useListing(extras, {
    search: (x) => [x.name, x.title, x.description, ...x.enables, ...x.packages],
    sorts: { name: (x) => x.title.toLowerCase(), status: (x) => `${statusOf(x) === 'needed' ? 0 : x.active ? 1 : x.installed ? 2 : 3}${x.title.toLowerCase()}` },
    sort: ['status', 'asc'],
    pageSize: 25,
  });
  const canInstall = !!view.data?.install_enabled;

  const columns: Column<Extra>[] = [
    {
      key: 'name', title: 'Module', sortable: true, width: '46%',
      render: (x) => (
        <Stack gap={4}>
          <Group gap={8}>
            <Text size="sm" fw={500}>{x.title}</Text>
            <Text size="xs" c="dimmed" className="mono">{x.name}{x.version ? ` ${x.version}` : ''}</Text>
          </Group>
          <Text size="xs" c="dimmed" lineClamp={2}>{x.description}</Text>
          {installing === x.name && <Progress value={100} animated size="xs" aria-label={`Installing ${x.name}`} />}
        </Stack>
      ),
    },
    {
      key: 'enables', title: 'Adds plugins',
      render: (x) => (
        <Group gap={4}>
          {x.enables.slice(0, 3).map((p) => {
            const [kind, name] = p.includes(':') ? p.split(':', 2) : ['', p];
            return <Tooltip key={p} label={kind || 'Plugin'} disabled={!kind}><Badge color="gray">{displayName(name.trim())}</Badge></Tooltip>;
          })}
          {x.enables.length > 3 && <Text size="xs" c="dimmed">+{x.enables.length - 3}</Text>}
        </Group>
      ),
    },
    { key: 'status', title: 'Status', sortable: true, render: (x) => <StatusChip active={x.active} installed={x.installed} /> },
    {
      key: 'action', title: <span className="sr-only">Action</span>, align: 'right',
      render: (x) => {
        const command = `pip install "cx[${x.name}]"`;
        if (x.installed && !outdated(x)) return null;
        if (!canInstall) return <Group gap={4} wrap="nowrap"><Code>{command}</Code><CopyButton value={command} label="Copy install command" /></Group>;
        return (
          <Button size="xs" variant="default" leftSection={<Download size={13} />} loading={installing === x.name}
            disabled={!!installing && installing !== x.name} onClick={() => install(x)}>
            {x.installed ? `Update to ${x.latest}` : 'Install'}
          </Button>
        );
      },
    },
  ];

  return (
    <Stack gap="md">
      {view.data && !view.data.install_enabled && (
        <Alert color="gray" variant="light">
          Installing from the console is off on this gateway. Install modules on the server with <Code>pip install "cx[name]"</Code>.
        </Alert>
      )}
      {view.data?.marketplace && (
        <Text size="xs" c="dimmed">
          Modules download from <span className="mono">{view.data.marketplace}</span> and are checked against their published sha256.
        </Text>
      )}
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search modules" onRefresh={view.refresh}
        empty={{ icon: <Package size={18} />, title: 'No optional modules', description: 'This build declares none.' }}
        toolbar={<Select value={status} onChange={(v) => v && setStatus(v)} aria-label="Status" w={190} data={STATUS_FILTER} />}>
        <DataTable label="Modules" columns={columns} rows={extras} listing={list} rowKey={(x) => x.name} />
      </ListShell>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Stack>
  );
}
