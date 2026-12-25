// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Select, Text } from '../../ui/kit';
import { Trash, UserPlus } from '../../icons';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { type Column, DataTable, ErrorBlock, Grants, Section, notify } from '../../ui';
import { RowMenu } from '../../ui/RowMenu';
import { NameAvatar } from '../../ui/NameAvatar';
import { Loading } from '../../ui/Loading';
import { StatusBadge } from '../../ui/status';

type Access = 'reader' | 'editor';
interface Named { id: string; email: string | null; name: string | null; role: Access; status: string }
interface Known { id: string; email: string | null; name: string | null }
interface View { people: Named[]; others: string[]; known: Known[] }

const ACCESS = [{ value: 'reader', label: 'Can read' }, { value: 'editor', label: 'Can edit' }];  // editors also add and remove documents
const label = (p: { email: string | null; name: string | null; id: string }) => p.email ?? p.name ?? p.id;

// Who is given this space by name. It writes the same grants as the space form; a role never opens a space.
export default function People({ spaceId }: { spaceId: string }) {
  const view = useApi<View>(`/admin/console/spaces/${encodeURIComponent(spaceId)}/people`);
  const [who, setWho] = useState<string | null>(null);
  const [role, setRole] = useState<Access>('reader');
  const set = async (person: string, next: Access | null, done: string) => {
    const ok = await notify(api(`/admin/console/spaces/${encodeURIComponent(spaceId)}/people`, 'PUT', { space_id: spaceId, person, role: next }), done);
    if (ok !== undefined) {
      setWho(null);
      view.reload();
    }
  };
  if (view.error) return <ErrorBlock error={view.error} onRetry={view.reload} />;
  if (!view.data) return <Loading compact />;
  const named = new Set(view.data.people.map((p) => p.id));
  const choices = view.data.known.filter((k) => !named.has(k.id)).map((k) => ({ value: k.id, label: label(k) }));
  type Row = Named;
  const columns: Column<Row>[] = [
    { key: 'person', width: '44%', title: 'Person', render: (p) => (
      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
        <NameAvatar name={p.email ?? p.id} size={32} />
        <div style={{ minWidth: 0 }}>
          <Group gap={6} wrap="nowrap">
            <Text size="sm" fw={500} truncate>{label(p)}</Text>
            {p.status !== 'active' && <StatusBadge tone="neutral">{p.status}</StatusBadge>}
          </Group>
          {p.name && p.email && <Text size="xs" c="dimmed" truncate>{p.name}</Text>}
        </div>
      </Group>
    ) },
    { key: 'access', width: '40%', title: 'Access', render: (p) => (
      <Select aria-label={`Access for ${label(p)}`} data={ACCESS} value={p.role} size="dense" w={180} maw="100%"
        onChange={(v) => v && void set(p.id, v as Access, 'Access changed')} />
    ) },
    { key: 'actions', width: '16%', align: 'right', title: <span className="sr-only">Actions</span>, render: (p) => (
      <RowMenu label={label(p)} actions={[{ key: 'remove', label: 'Remove', icon: <Trash size={16} />, danger: true, onClick: () => void set(p.id, null, 'Access removed') }]} />
    ) },
  ];
  return (
    <>
      <Section title="People" description="People given this space by name.">
        <div className="list-box grid-card">
          <div className="toolbar">
            <Select aria-label="Person" placeholder="Search people who signed in" data={choices} value={who} onChange={setWho}
              size="dense" className="grid-select" w={280} maw="100%" />
            <Select aria-label="Access" data={ACCESS} value={role} onChange={(v) => v && setRole(v as Access)}
              size="dense" className="grid-select" w={160} maw="100%" />
            <div className="toolbar-actions">
              <Button leftSection={<UserPlus size={16} />} disabled={!who} onClick={() => who && void set(who, role, 'Access given')}>Give access</Button>
            </div>
          </div>
          {view.data.people.length === 0
            ? <div className="grid-card-body"><Text size="sm" c="dimmed">Nobody is given this space by name yet.</Text></div>
            : <DataTable label="People" columns={columns} rows={view.data.people} rowKey={(p) => p.id} expanded={() => null} />}
        </div>
      </Section>
      {view.data.others.length > 0 && (
        <Section title="Other access" description="Groups and agents with access.">
          <Grants value={view.data.others} empty="None" />
        </Section>
      )}
    </>
  );
}
