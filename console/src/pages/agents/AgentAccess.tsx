// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Checkbox, Group, Select, SimpleGrid, Skeleton, Stack, TagsInput, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { api, session } from '../../api';
import { CodeBlock, Confirm, type ConfirmState, ErrorBlock, Section, notify } from '../../ui';
import { PERMISSIONS, StatusBadge } from '../../ui/status';
import { LifetimeField } from '../../ui/LifetimeField';
import { DEFAULT_LIFETIME, MAX_HOURS } from '../../ui/lifetimes';
import { Access, Granted } from './types';

export function AgentAccess({ agent, onChanged }: { agent: string; onChanged: () => void }) {
  const [base, setBase] = useState<Access | null>(null);  // as it is now
  const [preview, setPreview] = useState<Access | null>(null);  // with the groups being edited
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>([]);
  const [hours, setHours] = useState(DEFAULT_LIFETIME);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<Granted | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [adding, setAdding] = useState<{ space: string | null; access: string }>({ space: null, access: 'read' });
  const ask = (draft?: string[]) => api<Access>('/admin/console/agents/access', 'POST', { agent, groups: draft });
  const load = () => ask().then((a) => { setBase(a); setPreview(a); setGroups(a.groups); setScopes(a.scopes); }, (e: Error) => setError(e.message));
  useEffect(() => { void load(); }, [agent]);  // eslint-disable-line react-hooks/exhaustive-deps
  const editGroups = (next: string[]) => { setGroups(next); ask(next).then(setPreview, () => undefined); };
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const changed = !!base && (!same(groups, base.groups) || !same(scopes, base.scopes));
  const self = session.claims().jti ?? null;
  const label = (scope: string) => PERMISSIONS.find((x) => x.value === scope)?.label ?? scope;
  const save = () => {
    if (!base || !preview) return;
    const names = (xs: { name: string }[]) => xs.map((x) => x.name);
    const lines = [
      ...scopes.filter((x) => !base.scopes.includes(x)).map((x) => `Gains the ${label(x)} permission`),
      ...base.scopes.filter((x) => !scopes.includes(x)).map((x) => `Loses the ${label(x)} permission`),
      ...groups.filter((g) => !base.groups.includes(g)).map((g) => `Joins group ${g}`),
      ...base.groups.filter((g) => !groups.includes(g)).map((g) => `Leaves group ${g}`),
      ...names(preview.spaces.filter((x) => !base.spaces.some((b) => b.space_id === x.space_id))).map((n) => `Can now use ${n}`),
      ...names(base.spaces.filter((x) => !preview.spaces.some((b) => b.space_id === x.space_id))).map((n) => `Can no longer use ${n}`),
    ];
    setConfirm({
      title: 'Change permissions?', label: 'Save and reissue',
      body: (
        <Stack gap="xs">
          <ul className="change-list">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
          <Text size="sm" c="dimmed">{base.tokens ? `Its ${base.tokens === 1 ? 'token is' : `${base.tokens} tokens are`} revoked and one new token is issued. An agent at your identity provider changes at once and keeps its token.`
            : `A new token is issued for ${agent}.`}</Text>
        </Stack>
      ),
      run: async () => {
        setBusy(true);
        const done = await notify(api<Granted>('/admin/console/agents/grant', 'PUT', { agent, groups, scopes, ttl_hours: Number(hours) }), `Permissions changed for ${agent}`);
        setBusy(false);
        if (!done) return;
        if (self && done.revoked.includes(self)) { session.signOut(); return; }
        setIssued(done);
        onChanged();
        void load();
      },
    });
  };
  const grant = async (space: string, access: string) => {
    const done = await notify(api('/admin/console/agents/space', 'PUT', { agent, space_id: space, access }),
      access === 'none' ? 'Access removed' : 'Access given');
    if (done) { setAdding({ space: null, access: 'read' }); void load(); }
  };
  if (error) return <ErrorBlock error={error} />;
  if (!base || !preview) return <Skeleton height={240} />;
  const VIA: Record<string, string> = { admin: 'as an admin', agent: 'granted by name', everyone: 'open to everyone', group: 'through its groups' };
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing={32} verticalSpacing={32}>
      <Section title="Permissions" description="What it may do, and the groups that decide its spaces. Saving issues it a new token.">
        <Stack gap="md">
          <Checkbox.Group label="Permissions" value={scopes} onChange={(v) => setScopes(v.includes('cx:*') ? ['cx:*'] : v)}
            description="None chosen: search, read and write. All (*): every permission.">
            <Group gap="lg" mt={8}>
              {PERMISSIONS.map((perm) => (
                <Checkbox key={perm.value} value={perm.value} label={perm.label} disabled={perm.value !== 'cx:*' && scopes.includes('cx:*')} />
              ))}
            </Group>
          </Checkbox.Group>
          <TagsInput label="Groups" placeholder="Type and press Enter" value={groups} onChange={(v) => editGroups(v.map((g) => g.trim()).filter(Boolean))}
            description="Spaces that grant group:<name> become readable" />
          <LifetimeField label="New token expires after" value={hours} onChange={setHours} maw={300} description="For a token issued by this gateway" />
          <Group><Button loading={busy} disabled={!changed || !base.editable || Number(hours) > MAX_HOURS} onClick={save}>Save and reissue token</Button></Group>
          {issued?.token && (
            <Stack gap="sm">
              <Alert color="blue" variant="light" title={`New token for ${agent}`}>
                Copy it now. It is not stored and won't be shown again. Its earlier tokens no longer work.
              </Alert>
              <CodeBlock code={`export GATEWAY_TOKEN="${issued.token}"`} />
            </Stack>
          )}
          {issued && !issued.token && <Text size="sm" c="dimmed">Changed at your identity provider's agent; its token works as before, with the new permissions.</Text>}
        </Stack>
      </Section>
      <Section title="Spaces it can use" description={preview.admin ? 'An admin: it may read and write every space and every document.' : changed ? 'With the groups above, once saved.' : 'With its permissions and groups now.'}>
        <Stack gap="md">
          {preview.spaces.length === 0 ? <p className="side-quiet">No space grants it access yet.</p> : (
            <ul className="side-list">
              {preview.spaces.map((sp) => (
                <li key={sp.space_id}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm">{sp.name}</Text>
                    <Text size="xs" c="dimmed">{VIA[sp.via]}</Text>
                  </div>
                  <StatusBadge tone={sp.write ? 'success' : 'neutral'}>{sp.write ? 'Read and write' : 'Read'}</StatusBadge>
                  {sp.granted && !changed && (
                    <Button size="compact-xs" variant="subtle" color="gray" className="row-action-danger" onClick={() => grant(sp.space_id, 'none')}>Remove</Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!preview.admin && preview.other_spaces.length > 0 && !changed && (
            <Group align="flex-end" gap="xs">
              <Select label="Give it a space" placeholder="Choose a space" value={adding.space} style={{ flex: 1, minWidth: 180 }}
                data={preview.other_spaces.map((sp) => ({ value: sp.space_id, label: sp.name }))} onChange={(v) => setAdding({ ...adding, space: v })} />
              <Select aria-label="Access" value={adding.access} w={150} onChange={(v) => v && setAdding({ ...adding, access: v })}
                data={[{ value: 'read', label: 'Read' }, { value: 'write', label: 'Read and write' }]} />
              <Button variant="default" disabled={!adding.space} onClick={() => adding.space && grant(adding.space, adding.access)}>Give access</Button>
            </Group>
          )}
        </Stack>
      </Section>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </SimpleGrid>
  );
}
