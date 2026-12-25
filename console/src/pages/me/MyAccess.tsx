// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Group, Text } from '../../ui/kit';
import { useApi } from '../../api';
import { type Column, DataTable, ErrorBlock, Page, Section, useGo } from '../../ui';
import { Loading } from '../../ui/Loading';
import { NameAvatar } from '../../ui/NameAvatar';

interface Mine {
  sub: string; email: string | null; name: string | null; role: string | null; admin: boolean;
  spaces: { space_id: string; name: string; description: string; write: boolean }[]; memory_scope: string; memories: number;
}

// A signed-in person's view of what they may read and write, and who the gateway thinks they are
const ROLE: Record<string, string> = { admin: 'Admin', developer: 'Developer', member: 'Member', user: 'Member', owner: 'Admin' };

export default function MyAccess() {
  const view = useApi<Mine>('/me');
  const go = useGo();
  const columns: Column<Mine['spaces'][number]>[] = [
    { key: 'name', width: '55%', title: 'Space', render: (s) => <div><Text size="sm" fw={500}>{s.name || s.space_id}</Text><Text size="xs" c="dimmed">{s.description}</Text></div> },
    { key: 'access', width: '45%', title: 'You can', render: (s) => <Group gap={6}><Badge color="gray" variant="light">Read</Badge>{s.write && <Badge color="gray" variant="light">Write</Badge>}</Group> },
  ];
  return (
    <Page title="Profile" description="What you can read and change.">
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !view.data ? <Loading compact /> : (
        <>
          <Section title="You">
            <Group gap="md" wrap="nowrap">
              <NameAvatar name={view.data.email ?? view.data.sub} size={40} />
              <div>
                <Text fw={500}>{view.data.name ?? view.data.sub}</Text>
                <Text size="sm" c="dimmed">{view.data.email ?? view.data.sub}</Text>
              </div>
              <Badge color="gray" variant="light">{ROLE[view.data.role ?? 'member'] ?? 'Member'}</Badge>
            </Group>
          </Section>
          <Section title="Spaces you can use" description="Try a search with your access.">
            {view.data.spaces.length === 0 ? <Text size="sm" c="dimmed">No spaces yet. Ask your admin.</Text>
              : <DataTable label="Spaces you can use" columns={columns} rows={view.data.spaces} rowKey={(s) => s.space_id} onRowClick={() => go('search')} />}
          </Section>
        </>
      )}
    </Page>
  );
}
