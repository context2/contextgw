// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Button, Code, Group, Progress, Select, Stack, Text, Tooltip } from '@mantine/core';
import { Download, Package, Trash } from '../icons';
import { useState } from 'react';
import { type Modules as View, useApi } from '../api';
import { type Column, Confirm, type ConfirmState, CopyButton, DataTable, ListShell, toast, useListing } from '../ui';
import { moduleCall, moduleNow, uninstallState } from '../ui/moduleDialog';
import { displayName } from '../ui/names';
import { RestartBanner } from '../ui/restart';
import { RANK, STATUS_FILTER, StatusChip, statusOf } from './Marketplace';

type Extra = View['extras'][number];
const outdated = (x: Extra) => !!x.latest && !!x.version && x.latest !== x.version;

export function ModulesPanel() {
  const view = useApi<View>('/admin/console/modules');
  const [installing, setInstalling] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [status, setStatus] = useState('all');
  const [restart, setRestart] = useState(false);

  const run = async (extra: Extra, path: 'install' | 'update' | 'uninstall', body: object, success: string) => {
    setInstalling(extra.name);
    try {
      const done = path === 'uninstall'
        ? await moduleCall(path, body, success)  // a failure goes on to the dialog, which shows it
        : await moduleNow(path, body, success, `Could not ${path} ${extra.title}`);
      if (done?.restart_required) setRestart(true);
    } finally {
      setInstalling(null);
      view.reload();
    }
  };
  const install = (extra: Extra) => {
    const update = !!extra.version && (outdated(extra) || !!extra.blocked);
    if (update) return run(extra, 'update', { extra: extra.name }, `Updated the ${extra.title} module to ${extra.latest}`);
    return run(extra, 'install', { extra: extra.name, version: extra.latest ?? undefined },
      `Installed the ${extra.title} module${extra.latest ? ` ${extra.latest}` : ''}`);
  };
  const uninstall = (extra: Extra) => setConfirm(uninstallState(extra, () =>
    run(extra, 'uninstall', { extra: extra.name }, `Uninstalled the ${extra.title} module`)));

  const all = view.data?.extras ?? [];
  const extras = all.filter((x) => status === 'all' || statusOf(x) === status || (status === 'installed' && x.active));
  const list = useListing(extras, {
    search: (x) => [x.name, x.title, x.description, ...x.enables, ...x.packages],
    sorts: { name: (x) => x.title.toLowerCase(), status: (x) => `${RANK[statusOf(x)]}${x.title.toLowerCase()}` },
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
    {
      key: 'status', title: 'Status', sortable: true,
      render: (x) => (x.blocked
        ? <Tooltip label={`It ${x.blocked}`} multiline w={280}><Badge color="red" variant="light">Blocked</Badge></Tooltip>
        : (
          <Tooltip label={`In use: ${x.uses.join(', ')}`} disabled={!x.uses.length} multiline w={280}>
            <span><StatusChip active={x.active} installed={x.installed} /></span>
          </Tooltip>
        )),
    },
    {
      key: 'action', title: <span className="sr-only">Action</span>, align: 'right',
      render: (x) => {
        const needsUpdate = !!x.version && !!x.latest && (outdated(x) || !!x.blocked);
        const command = `cx module ${needsUpdate ? 'update' : 'install'} ${x.name}`;
        if (!canInstall) {
          if (x.installed && !needsUpdate) return null;
          return <Group gap={4} wrap="nowrap"><Code>{command}</Code><CopyButton value={command} label="Copy the command" /></Group>;
        }
        const busy = !!installing && installing !== x.name;
        return (
          <Group gap={6} wrap="nowrap" justify="flex-end">
            {(!x.installed || needsUpdate) && (
              <Button variant="default" leftSection={<Download size={13} />} loading={installing === x.name}
                disabled={busy || (!x.latest && !!view.data?.marketplace)} onClick={() => install(x)}>
                {needsUpdate ? `Update to ${x.latest}` : 'Install'}
              </Button>
            )}
            {x.version && (
              <Tooltip label={`In use: ${x.uses.join(', ')}`} disabled={!x.uses.length} multiline w={280}>
                <span>
                <Button variant="default" className="btn-danger" leftSection={<Trash size={13} />}
                  disabled={busy || installing === x.name} data-blocked={x.uses.length > 0 || undefined}
                  onClick={() => (x.uses.length
                    ? toast('info', `Remove it from ${x.uses.join(', ')} first, then uninstall.`, `${x.title} is in use`)
                    : uninstall(x))}>
                  Uninstall
                </Button>
                </span>
              </Tooltip>
            )}
          </Group>
        );
      },
    },
  ];

  return (
    <Stack gap="md">
      {restart && <RestartBanner>A module that was already loaded changed. Restart the gateway to finish.</RestartBanner>}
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
        search={list.search} onSearch={list.setSearch} placeholder="Search modules" onRefresh={view.refresh}
        empty={{ icon: <Package size={18} />, title: 'No optional modules', description: 'This build declares none.' }}
        toolbar={<Select value={status} onChange={(v) => v && setStatus(v)} aria-label="Status" w={190} data={STATUS_FILTER} />}>
        <DataTable label="Modules" columns={columns} rows={extras} listing={list} rowKey={(x) => x.name} />
      </ListShell>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Stack>
  );
}
