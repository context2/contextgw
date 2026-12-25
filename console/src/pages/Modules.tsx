// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Code, Group, Select, Stack, Text, Tooltip } from '../ui/kit';
import { useState } from 'react';
import { type Modules as View, useApi } from '../api';
import { type Column, CopyButton, DataTable, ListShell, Section, useGo, useListing } from '../ui';
import { ModuleName } from '../ui/MarketRow';
import { PluginIcon } from '../ui/PluginIcon';
import { type Extra, ModuleButtons, ModuleNote, outdated, useModuleActions } from '../ui/moduleActions';
import { displayName } from '../ui/names';
import { RestartBanner } from '../ui/restart';
import { RANK, STATUS_FILTER, StatusChip, statusOf } from './Marketplace';

export function ModulesPanel() {
  const go = useGo();
  const view = useApi<View>('/admin/console/modules');
  const actions = useModuleActions(view.reload);
  const [status, setStatus] = useState('all');

  const all = view.data?.extras ?? [];
  const extras = all.filter((x) => status === 'all' || statusOf({ ...x, blocked: !!x.blocked }) === status || (status === 'installed' && x.active));
  const list = useListing(extras, {
    search: (x) => [x.name, x.title, x.description, ...x.enables, ...x.packages],
    sorts: { name: (x) => x.title.toLowerCase(), status: (x) => `${RANK[statusOf({ ...x, blocked: !!x.blocked })]}${x.title.toLowerCase()}` },
    sort: ['name', 'asc'],  // a fixed order: a row stays where it is while it installs
    pageSize: 25,
  });
  const canInstall = !!view.data?.install_enabled;

  const controls = (x: Extra) => {
    const needsUpdate = !!x.version && !!x.latest && (outdated(x) || !!x.blocked);
    const command = `cx module ${needsUpdate ? 'update' : 'install'} ${x.name}`;
    if (!canInstall) {
      if (x.installed && !needsUpdate) return null;
      return <Group gap={4} wrap="nowrap"><Code>{command}</Code><CopyButton value={command} label="Copy the command" /></Group>;
    }
    return <ModuleButtons x={x} actions={actions} canInstall={canInstall} />;
  };
  const chips = (x: Extra) => x.enables.length > 0 && (
    <Group gap={4}>
      {x.enables.slice(0, 4).map((p) => {
        const [kind, name] = p.includes(':') ? p.split(':', 2) : ['', p];
        return <Tooltip key={p} label={kind || 'Plugin'} disabled={!kind}><Badge color="gray">{displayName(name.trim())}</Badge></Tooltip>;
      })}
      {x.enables.length > 4 && <Text size="xs" c="dimmed">+{x.enables.length - 4}</Text>}
    </Group>
  );

  const columns: Column<Extra>[] = [
    {
      key: 'name', title: 'Module', sortable: true, width: 260,
      render: (x) => <ModuleName icon={<PluginIcon name={x.name} kind="connector" size={36} />} title={x.title}
        id={`${x.name}${x.version ? ` ${x.version}` : ''}`} />,
    },
    {
      key: 'about', title: 'What it adds',
      render: (x) => (
        <Stack gap={6} py={4}>
          <Text size="sm" c="dimmed" lineClamp={2}>{x.description}</Text>{chips(x)}
          {(actions.phases[x.name] || x.blocked || (x.installed && x.uses.length > 0))
            && <ModuleNote x={x} actions={actions} />}
        </Stack>
      ),
    },
    {
      key: 'status', title: 'Status', sortable: true, width: 160,
      render: (x) => <StatusChip active={x.active} installed={x.installed} blocked={!!x.blocked} />,
    },
    { key: 'actions', title: <span className="sr-only">Actions</span>, render: (x) => controls(x) },
  ];

  return (
    <Stack gap="md">
      {actions.restart && <RestartBanner>A module that was already loaded changed. Restart the gateway to finish.</RestartBanner>}
      {view.data && !view.data.install_enabled && (
        <Alert color="gray" variant="light">
          Installing from the console is off on this gateway. Manage modules on the server with <Code>cx module</Code>.
        </Alert>
      )}
      {view.data?.install_enabled && !view.data.marketplace && (
        <Alert color="gray" variant="light">This image holds no modules to install.</Alert>
      )}
      <Section title="Modules" description={view.data?.marketplace
        ? 'Packages that add plugins. Each is checked against its sha256 and installs pinned, hashed dependencies.'
        : 'Packages that add plugins to the gateway.'}>
        <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: all.length, filtered: list.filtered.length }}
          search={list.search} onSearch={list.setSearch} placeholder="Search modules" onClear={() => setStatus('all')}
          empty={{ art: 'modules', title: 'No optional modules', description: 'This build declares none.',
            action: <Button variant="default" onClick={() => go('marketplace')}>Open plugins</Button> }}
          toolbar={<Select value={status} onChange={(v) => v && setStatus(v)} aria-label="Status" w={190} data={STATUS_FILTER} />}>
          <DataTable label="Modules" columns={columns} rows={list.rows} listing={list} rowKey={(x) => x.name} />
        </ListShell>
      </Section>
    </Stack>
  );
}
