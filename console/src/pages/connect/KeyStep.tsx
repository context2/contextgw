// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Checkbox, SimpleGrid, Stack, Switch, Text, TextInput, NumberInput } from '@mantine/core';
import { session } from '../../api';
import { FormGrid } from '../../ui';
import { UserPicker } from '../../ui/UserPicker';
import { LifetimeField } from '../../ui/LifetimeField';
import { GroupsInput, useGroupChoices } from '../groupPicker';
import { PRESETS, presetFor } from './clients';

export interface Access {
  name: string; scopes: string[]; groups: string[]; act: string; hours: string;
  tokenRate: number | ''; tokens: number | ''; rate: number | ''; discover: boolean;
}
export const NAME = /^[A-Za-z0-9._@-]{1,128}$/;
const BELOW = ['label', 'input', 'description', 'error'] as const;

// What each permission lets an agent do, in the fine-grained list
const GRANTS: { value: string; label: string; text: string }[] = [
  { value: 'cx:search', label: 'Search', text: 'Find ranked, cited passages in the spaces it may read.' },
  { value: 'cx:read', label: 'Read', text: 'Everything Search does, plus whole documents, the graph, tables and its memories.' },
  { value: 'cx:write', label: 'Write', text: 'Push and delete documents in spaces it may write to, and keep memories.' },
  { value: 'cx:spaces', label: 'Create spaces', text: 'Create spaces, and connect, change, sync and remove their sources.' },
  { value: 'cx:*', label: 'All (*)', text: 'Every permission above. It never makes the agent an admin: that is a role, set when the key is made.' },
];

export function problems(a: Access) {
  return {
    name: !NAME.test(a.name) ? 'Letters, numbers, . _ - or @, up to 128' : '',
    groups: a.groups.some((g) => !NAME.test(g)) ? 'Plain names, such as engineering' : '',
    act: a.act && !NAME.test(a.act) ? 'A plain user name, such as alice' : '',
  };
}

// Name the agent and pick what it may do; the rest sits under More options
export function KeyStep({ value, onChange, tried, onName }: { value: Access; onChange: (a: Access) => void; tried: boolean; onName: () => void }) {
  const choices = useGroupChoices();
  const admin = session.can('tokens:manage');  // acting for a person is an admin's; the gateway refuses it to anyone else
  const bad = problems(value);
  const set = (patch: Partial<Access>) => onChange({ ...value, ...patch });
  const chosen = presetFor(value.scopes)?.id ?? '';

  return (
    <Stack gap="xl">
      <FormGrid>
        <TextInput label="Agent name" required inputWrapperOrder={[...BELOW]} placeholder="support-bot" value={value.name}
          description="Its name, as spaces list it." error={tried && bad.name}
          onChange={(e) => { onName(); set({ name: e.currentTarget.value.trim() }); }} />
      </FormGrid>

      <fieldset className="plain-set">
        <legend>Access</legend>
        <div className="preset-grid" role="radiogroup" aria-label="Access">
          {PRESETS.map((p) => (
            <label key={p.id} htmlFor={`preset-${p.id}`} aria-label={`${p.label}. ${p.text}`} className="pick pick-col" data-on={chosen === p.id || undefined}>
              <input id={`preset-${p.id}`} type="radio" name="preset" value={p.id} checked={chosen === p.id} onChange={() => set({ scopes: p.scopes })} />
              <span className="pick-text"><b>{p.label}</b><small>{p.text}</small></span>
            </label>
          ))}
        </div>
      </fieldset>

      <details className="more">
        <summary>More options</summary>
        <Stack gap="lg" pt="md">
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg" verticalSpacing="lg" style={{ alignItems: 'start' }}>
            <GroupsInput label="Groups" inputWrapperOrder={[...BELOW]} placeholder="Type a group and press Enter" value={value.groups} data={choices}
              description={admin ? 'Spaces shared with these groups.' : 'Only groups you belong to.'}
              error={tried && bad.groups} onChange={(groups) => set({ groups })} />
            <LifetimeField label="Expires after" value={value.hours} onChange={(hours) => set({ hours })} description="The key stops working after this." />
            {admin && <UserPicker value={value.act} error={tried ? bad.act : undefined} onChange={(act) => set({ act })} />}
            <NumberInput label="Requests per minute" inputWrapperOrder={[...BELOW]} placeholder="The gateway's key limit" min={1}
              value={value.tokenRate} description="Throttles this key alone, not the agent"
              onChange={(v) => set({ tokenRate: v === '' ? '' : Number(v) })} />
          </SimpleGrid>

          <Stack gap="xs">
            <Text size="sm" fw={500}>Permissions</Text>
            <Checkbox.Group value={value.scopes} onChange={(v) => set({ scopes: v.includes('cx:*') ? ['cx:*'] : v })} aria-label="Permissions">
              <div className="perm-list">
                {GRANTS.map((g) => {
                  const off = g.value !== 'cx:*' && value.scopes.includes('cx:*');
                  return (
                    <div key={g.value} className="perm-row" data-disabled={off || undefined}>
                      <Checkbox value={g.value} disabled={off} label={g.label} description={g.text} />
                    </div>
                  );
                })}
              </div>
            </Checkbox.Group>
            {value.scopes.length === 0 && <Text size="xs" c="dimmed">Leave empty to search, read and write.</Text>}
          </Stack>

          {session.can('agents:manage') && (
            <Stack gap="md">
              <Text size="sm" fw={500}>Limits</Text>
              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg" verticalSpacing="lg" style={{ alignItems: 'start' }}>
                <NumberInput label="Tokens per day" inputWrapperOrder={[...BELOW]} placeholder="The gateway's default" min={1} thousandSeparator
                  value={value.tokens} description="Most it may use in a day" onChange={(v) => set({ tokens: v === '' ? '' : Number(v) })} />
                <NumberInput label="Agent requests per minute" inputWrapperOrder={[...BELOW]} placeholder="The gateway's default" min={1}
                  value={value.rate} description="Most it may call in a minute" onChange={(v) => set({ rate: v === '' ? '' : Number(v) })} />
              </SimpleGrid>
              <Switch label="Auto discovery" checked={value.discover} onChange={(e) => set({ discover: e.currentTarget.checked })}
                description="The gateway picks the best space." />
            </Stack>
          )}
        </Stack>
      </details>
    </Stack>
  );
}
