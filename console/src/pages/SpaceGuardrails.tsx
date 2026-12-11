// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Anchor, Badge, Button, Group, Select, Switch, Text, Tooltip } from '@mantine/core';
import { Lock, RotateCcw } from '../icons';
import { useEffect, useState } from 'react';
import { api, type Guardrails, type SpaceDetail, useApi } from '../api';
import { ErrorBlock, Section, notify, useGo } from '../ui';
import { displayName } from '../ui/names';
import { spaceConfig } from './SpaceForm';
import { PluginIcon } from '../ui/PluginIcon';
import { SkeletonRows } from '../ui/Skeletons';

const NONE: string[] = [];
const LOCKED = ['secrets-redaction'];  // the gateway refuses to turn these off for a space

// Which content guardrails run on this space's answers: the gateway's defaults, each one switchable per space.
export default function SpaceGuardrails({ space, onSaved }: { space: SpaceDetail; onSaved: () => void }) {
  const gateway = useApi<Guardrails>('/admin/console/guardrails');
  const go = useGo();
  const savedOn = space.guardrails ?? NONE;
  const savedOff = space.guardrails_off ?? NONE;
  const [on, setOn] = useState<string[]>(savedOn);
  const [off, setOff] = useState<string[]>(savedOff);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setOn(savedOn); setOff(savedOff); }, [savedOn, savedOff]);

  if (gateway.error) return <ErrorBlock error={gateway.error} />;
  if (!gateway.data) return <SkeletonRows rows={3} mark={false} />;
  const defaults = gateway.data.active;
  const available = gateway.data.available;
  const names = [...defaults, ...available.map((g) => g.name).filter((n) => !defaults.includes(n)),
    ...on.filter((n) => !defaults.includes(n) && !available.some((g) => g.name === n))];
  const info = (name: string) => available.find((g) => g.name === name);
  const running = (name: string) => (defaults.includes(name) ? !off.includes(name) : on.includes(name));
  const set = (name: string, value: boolean) => {
    if (defaults.includes(name)) setOff(value ? off.filter((n) => n !== name) : [...off, name]);
    else setOn(value ? [...on, name] : on.filter((n) => n !== name));
  };
  const dirty = JSON.stringify([on, off]) !== JSON.stringify([savedOn, savedOff]);
  const ready = (gateway.data.templates ?? []).filter((t) => !t.missing.length);
  const applyTemplate = (id: string | null) => {  // the space runs the template's guardrails: extras turned on, the rest of the defaults off
    const chosen = ready.find((t) => t.id === id);
    if (!chosen) return;
    setOn(chosen.guardrails.filter((n) => !defaults.includes(n)));
    setOff(defaults.filter((n) => !chosen.guardrails.includes(n) && !LOCKED.includes(n)));
  };
  const changed = off.length + on.length;
  const save = async () => {
    setSaving(true);
    const done = await notify(api(`/admin/console/spaces/${encodeURIComponent(space.space_id)}`, 'PUT',
      { ...spaceConfig(space), guardrails: on, guardrails_off: off }), 'Space guardrails saved');
    setSaving(false);
    if (done !== undefined) onSaved();
  };

  return (
    <Section title="Content guardrails"
      description={<>
        What runs on answers from this space. Defaults come from the gateway chain
        (<Anchor size="sm" onClick={() => go('guardrails', 'content')}>edit defaults</Anchor>); turn any on or off here.
      </>}
      actions={
        <Group gap={8} w={{ base: '100%', sm: 'auto' }}>
          <Select placeholder="Apply a template" aria-label="Apply a template to this space" w={{ base: '100%', sm: 200 }} value={null}
            data={ready.map((t) => ({ value: t.id, label: t.title }))} onChange={applyTemplate} />
          {changed > 0 && !dirty && (
            <Button variant="subtle" color="gray" leftSection={<RotateCcw size={13} />} onClick={() => { setOn([]); setOff([]); }}>
              Use defaults
            </Button>
          )}
          {dirty && (
            <>
              <Button variant="subtle" color="gray" disabled={saving} onClick={() => { setOn(savedOn); setOff(savedOff); }}>Discard</Button>
              <Button loading={saving} onClick={save}>Save</Button>
            </>
          )}
        </Group>
      }>
      <div className="table-wrap">
        {names.map((name) => {
          const g = info(name);
          const locked = LOCKED.includes(name);
          const isDefault = defaults.includes(name);
          const missing = !!g && !g.installed;
          const value = running(name);
          return (
            <Group key={name} className="row-divided" px="md" py={12} gap="md" wrap="nowrap" align="flex-start">
              <span className="tile-icon icon-sm"><PluginIcon name={name} size={44} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Group gap={8}>
                  <Text size="sm" fw={500}>{displayName(name)}</Text>
                  {isDefault && <Badge color="gray">Default</Badge>}
                  {value !== isDefault && <Badge variant="outline">{value ? 'Added for this space' : 'Off for this space'}</Badge>}
                </Group>
                <Text size="sm" c="dimmed">{g?.description || 'A custom content guardrail.'}</Text>
                {missing && (
                  <Text size="xs" c="dimmed" mt={4}>
                    Needs the {g?.extra} module. <Anchor size="xs" onClick={() => go('marketplace', 'modules')}>Install</Anchor>
                  </Text>
                )}
              </div>
              {locked ? (
                <Tooltip label="Always on for every space">
                  <Group gap={6} wrap="nowrap" c="dimmed"><Lock size={13} /><Text size="xs">Always on</Text></Group>
                </Tooltip>
              ) : (
                <Switch checked={value} disabled={missing && !value} onChange={(e) => set(name, e.currentTarget.checked)}
                  aria-label={`${displayName(name)} for this space`} />
              )}
            </Group>
          );
        })}
      </div>
    </Section>
  );
}
