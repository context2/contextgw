// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Code, Group, Select, Stack, Text, Tooltip } from '@mantine/core';
import { Package } from '../icons';
import { useState } from 'react';
import { type Modules as View, useApi } from '../api';
import { CopyButton, ListShell, useListing } from '../ui';
import { MarketRow } from '../ui/MarketRow';
import { PluginIcon } from '../ui/PluginIcon';
import { type Extra, ModuleButtons, ModuleNote, outdated, useModuleActions } from '../ui/moduleActions';
import { displayName } from '../ui/names';
import { RestartBanner } from '../ui/restart';
import { RANK, STATUS_FILTER, StatusChip, statusOf } from './Marketplace';

export function ModulesPanel() {
  const view = useApi<View>('/admin/console/modules');
  const actions = useModuleActions(view.reload);
  const [status, setStatus] = useState('all');

  const all = view.data?.extras ?? [];
  const extras = all.filter((x) => status === 'all' || statusOf(x) === status || (status === 'installed' && x.active));
  const list = useListing(extras, {
    search: (x) => [x.name, x.title, x.description, ...x.enables, ...x.packages],
    sorts: { name: (x) => x.title.toLowerCase(), status: (x) => `${RANK[statusOf(x)]}${x.title.toLowerCase()}` },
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

  return (
    <Stack gap="md">
      {actions.restart && <RestartBanner>A module that was already loaded changed. Restart the gateway to finish.</RestartBanner>}
      {view.data && !view.data.install_enabled && (
        <Alert color="gray" variant="light">
          Installing from the console is off on this gateway. Manage modules on the server with <Code>cx module</Code>.
        </Alert>
      )}
      {view.data?.install_enabled && !view.data.marketplace && (
        <Alert color="yellow" variant="light">
          No marketplace is set, so modules cannot be installed. Set <Code>console.marketplace</Code> and{' '}
          <Code>console.marketplace_key</Code> in values.yaml.
        </Alert>
      )}
      {view.data?.marketplace === 'built in' && (
        <Text size="xs" c="dimmed">
          Modules come with this image. Each is checked against its sha256, and its dependencies install from pinned,
          hashed versions.
        </Text>
      )}
      {view.data?.marketplace && view.data.marketplace !== 'built in' && (
        <Text size="xs" c="dimmed">
          Modules download from <span className="mono">{view.data.marketplace}</span>. Each is checked against its signed
          sha256, and its dependencies install from pinned, hashed versions.
        </Text>
      )}
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search modules"
        empty={{ icon: <Package size={18} />, title: 'No optional modules', description: 'This build declares none.' }}
        toolbar={<Select value={status} onChange={(v) => v && setStatus(v)} aria-label="Status" w={190} data={STATUS_FILTER} />}>
        <div className="mlist">
          {list.filtered.map((x) => (
            <MarketRow key={x.name} icon={<PluginIcon name={x.name} kind="connector" size={44} />} title={x.title}
              id={`${x.name}${x.version ? ` ${x.version}` : ''}`} description={x.description} chips={chips(x)}
              status={x.blocked ? <Badge color="red" variant="light">Blocked</Badge> : <StatusChip active={x.active} installed={x.installed} />}
              note={<ModuleNote x={x} actions={actions} />} actions={controls(x)} />
          ))}
        </div>
      </ListShell>
    </Stack>
  );
}
