// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { NumberInput, Switch, TextInput } from '../../ui/kit';
import { session } from '../../api';
import { Bare, CardGrid, Inline, Disclosure, Row, Rows, ToggleCard } from '../../ui/FormRows';
import { SettingGroup } from '../../ui/SettingRow';
import { UserPicker } from '../../ui/UserPicker';
import { LifetimeField } from '../../ui/LifetimeField';
import { GroupsInput, useGroupChoices } from '../groupPicker';
import { PRESETS, presetFor } from './clients';

export interface Access {
  name: string; scopes: string[]; groups: string[]; act: string; hours: string;
  tokenRate: number | ''; tokens: number | ''; rate: number | ''; discover: boolean;
}
const NAME = /^[A-Za-z0-9._@-]{1,128}$/;

// What each permission lets an agent do, in the fine-grained list
const GRANTS: { value: string; label: string; text: string }[] = [
  { value: 'cx:search', label: 'Search', text: 'Find cited passages it may read.' },
  { value: 'cx:read', label: 'Read', text: 'Search, plus whole documents and memories.' },
  { value: 'cx:write', label: 'Write', text: 'Add and delete documents, keep memories.' },
  { value: 'cx:spaces', label: 'Create spaces', text: 'Create spaces and manage their sources.' },
  { value: 'cx:*', label: 'All', text: 'Every permission above, never admin.' },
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
  const toggle = (scope: string, on: boolean) => {
    if (scope === 'cx:*') return set({ scopes: on ? ['cx:*'] : [] });
    set({ scopes: on ? [...value.scopes, scope] : value.scopes.filter((s) => s !== scope) });
  };

  return (
    <Rows>
      <Row label="Agent name" description="Its name, as spaces list it." htmlFor="key-name" required>
        <TextInput id="key-name" required placeholder="support-bot" value={value.name} error={tried && bad.name}
          onChange={(e) => { onName(); set({ name: e.currentTarget.value.trim() }); }} />
      </Row>

      <Row label="Access" description="What the key may do." stacked>
        <CardGrid label="Access">
          {PRESETS.map((p) => (
            <ToggleCard key={p.id} name="preset" value={p.id} label={p.label} checked={chosen === p.id}
              onChange={() => set({ scopes: p.scopes })} title={p.label} text={p.text} />
          ))}
        </CardGrid>
      </Row>

      <Disclosure title="More options" description="Groups, expiry, permissions and limits.">
        <Rows>
          <Row label="Groups" description={admin ? 'Spaces shared with these groups.' : 'Only groups you belong to.'}>
            <Bare>
              <GroupsInput label="Groups" placeholder="Type a group and press Enter" value={value.groups} data={choices}
                error={tried && bad.groups} onChange={(groups) => set({ groups })} />
            </Bare>
          </Row>
          <Row label="Expires after" description="The key stops working then.">
            <Bare><LifetimeField label="Expires after" value={value.hours} onChange={(hours) => set({ hours })} /></Bare>
          </Row>
          {admin && (
            <Row label="Acts for user" description="Optional. Narrows what the agent sees.">
              <Bare><UserPicker value={value.act} description="" error={tried ? bad.act : undefined} onChange={(act) => set({ act })} /></Bare>
            </Row>
          )}
          <Row label="Key request rate" description="Throttles this key alone." htmlFor="key-rate">
            <NumberInput id="key-rate" placeholder="Default" min={1} suffix="per min"
              value={value.tokenRate} onChange={(v) => set({ tokenRate: v === '' ? '' : Number(v) })} />
          </Row>
          <Row label="Permissions" description="Leave all off to search, read and write." stacked>
            <CardGrid label="Permissions" role="group">
              {GRANTS.map((g) => (
                <ToggleCard key={g.value} type="checkbox" value={g.value} label={g.label} title={g.label} text={g.text}
                  checked={value.scopes.includes(g.value)} disabled={g.value !== 'cx:*' && value.scopes.includes('cx:*')}
                  onChange={(on) => toggle(g.value, on)} />
              ))}
            </CardGrid>
          </Row>

          {session.can('agents:manage') && (
            <SettingGroup title="Agent limits">
              <Row label="Tokens per day" description="Most it may use in a day." htmlFor="key-tokens">
                <NumberInput id="key-tokens" placeholder="Default" min={1} suffix="per day"
                  value={value.tokens} onChange={(v) => set({ tokens: v === '' ? '' : Number(v) })} />
              </Row>
              <Row label="Agent request rate" description="Most it may call in a minute." htmlFor="key-agent-rate">
                <NumberInput id="key-agent-rate" placeholder="Default" min={1} suffix="per min"
                  value={value.rate} onChange={(v) => set({ rate: v === '' ? '' : Number(v) })} />
              </Row>
              <Row label="Auto discovery" description="The gateway picks the best space.">
                <Inline><Switch aria-label="Auto discovery" checked={value.discover} onChange={(e) => set({ discover: e.currentTarget.checked })} /></Inline>
              </Row>
            </SettingGroup>
          )}
        </Rows>
      </Disclosure>
    </Rows>
  );
}
