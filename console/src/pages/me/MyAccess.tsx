// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Group, Text } from '../../ui/kit';
import { useApi } from '../../api';
import { ErrorBlock, Page, Section } from '../../ui';
import { DetailsList } from '../../ui/FormRows';
import { Loading } from '../../ui/Loading';
import { NameAvatar } from '../../ui/NameAvatar';

interface Mine { sub: string; email: string | null; name: string | null; role: string | null; admin: boolean }

// A signed-in person's view of who the gateway thinks they are
const ROLE: Record<string, string> = { admin: 'Admin', developer: 'Developer', member: 'Member', user: 'Member', owner: 'Admin' };

export default function MyAccess() {
  const view = useApi<Mine>('/me');
  const role = ROLE[view.data?.role ?? 'member'] ?? 'Member';
  return (
    <Page title="Profile" description="Who you are here.">
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !view.data ? <Loading compact /> : (
        <Section title="You" description="Your name, email and role.">
          <Group gap="md" wrap="nowrap">
            <NameAvatar name={view.data.email ?? view.data.sub} size={48} />
            <div style={{ minWidth: 0 }}>
              <Text fw={500} truncate>{view.data.name ?? view.data.sub}</Text>
              <Text size="sm" c="dimmed" truncate>{view.data.email ?? view.data.sub}</Text>
            </div>
            <Badge color="gray" variant="light">{role}</Badge>
          </Group>
          <DetailsList label="Profile" items={[
            ['Name', view.data.name ?? view.data.sub],
            ...(view.data.email ? [['Email', view.data.email] as [string, string]] : []),
            ['Role', role],
          ]} />
        </Section>
      )}
    </Page>
  );
}
