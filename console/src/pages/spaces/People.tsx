// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Select, Text } from '@mantine/core';
import { Trash } from '../../icons';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { ErrorBlock, Grants, Section, notify } from '../../ui';
import { Orb } from '../../ui/Orb';
import { Loading } from '../../ui/Loading';
import { StatusBadge } from '../../ui/status';

type Access = 'reader' | 'editor';
interface Named { id: string; email: string | null; name: string | null; role: Access; status: string }
interface Known { id: string; email: string | null; name: string | null }
interface View { people: Named[]; others: string[]; known: Known[] }

const ACCESS = [{ value: 'reader', label: 'Reader: search and read' }, { value: 'editor', label: 'Editor: also add and remove documents' }];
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
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!view.data) return <Loading compact />;
  const named = new Set(view.data.people.map((p) => p.id));
  const choices = view.data.known.filter((k) => !named.has(k.id)).map((k) => ({ value: k.id, label: label(k) }));
  return (
    <>
      <Section title="People" description="Give a person access by name. Everyone listed here can read this space; editors can also change its documents.">
        <Group align="flex-end" wrap="wrap" mb="md">
          <Select label="Person" placeholder="Search people who signed in" searchable data={choices} value={who} onChange={setWho}
            nothingFoundMessage="Nobody else has signed in yet" w={300} />
          <Select label="Access" data={ACCESS} value={role} onChange={(v) => v && setRole(v as Access)} allowDeselect={false} w={300} />
          <Button disabled={!who} onClick={() => who && void set(who, role, 'Access given')}>Give access</Button>
        </Group>
        {view.data.people.length === 0 ? <Text size="sm" c="dimmed">Nobody is given this space by name yet.</Text> : (
          <div className="rows">
            {view.data.people.map((p) => (
              <Group key={p.id} justify="space-between" wrap="nowrap" className="row">
                <Group gap="sm" wrap="nowrap">
                  <Orb name={p.email ?? p.id} size={32} />
                  <div>
                    <Group gap={6}>
                      <Text size="sm" fw={500}>{label(p)}</Text>
                      {p.status !== 'active' && <StatusBadge tone="neutral">{p.status.charAt(0).toUpperCase() + p.status.slice(1)}</StatusBadge>}
                    </Group>
                    {p.name && p.email && <Text size="xs" c="dimmed">{p.name}</Text>}
                  </div>
                </Group>
                <Group gap="xs" wrap="nowrap">
                  <Select aria-label={`Access for ${label(p)}`} data={ACCESS} value={p.role} allowDeselect={false} w={280}
                    onChange={(v) => v && void set(p.id, v as Access, 'Access changed')} />
                  <Button variant="subtle" color="red" aria-label={`Remove ${label(p)}`} leftSection={<Trash size={14} />}
                    onClick={() => void set(p.id, null, 'Access removed')}>Remove</Button>
                </Group>
              </Group>
            ))}
          </div>
        )}
      </Section>
      {view.data.others.length > 0 && (
        <Section title="Other grants" description="Groups, agents and anything not tied to a person. Change them with Edit on the Access tab.">
          <Grants value={view.data.others} empty="None" />
        </Section>
      )}
    </>
  );
}
