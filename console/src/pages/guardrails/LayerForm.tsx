// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, NumberInput, Switch, Text, TextInput } from '../../ui/kit';
import { useState } from 'react';
import { type GuardrailLayer, type SecuritySettings, api, session } from '../../api';
import { Section, notify } from '../../ui';
import { StageTitle } from '../../ui/CheckRows';
import { useUnsavedWarning } from '../../ui/FormRows';
import { Inline, SettingGroup, SettingRow } from '../../ui/SettingRow';

type Draft = Omit<SecuritySettings, 'webhook_secret_set' | 'webhook_secret'> & { webhook_on: boolean; webhook_ref: string };
const SECRET_REF = /^env:[A-Za-z_][A-Za-z0-9_]*$/;
const ENV_OR_URL = /^(env:[A-Za-z_][A-Za-z0-9_]*|(https?|valkey|redis|rediss):\/\/\S+)$/;
const hasPassword = (v: string) => /^[a-z]+:\/\/[^/@]*:[^/@]*@/i.test(v);

export function LayerForm({ layer, step, settings, onDone }: {
  layer: GuardrailLayer; step: number; settings: SecuritySettings; onDone: (changed: boolean) => void;
}) {
  const [start] = useState<Draft>(() => ({ ...settings, webhook_on: settings.webhook_secret_set, webhook_ref: settings.webhook_secret ?? '' }));
  const [d, setD] = useState<Draft>(start);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD({ ...d, [key]: value });

  const problems: Record<string, string> = {};
  if (d.rate_store && !ENV_OR_URL.test(d.rate_store)) problems.rate_store = 'A valkey:// or redis:// URL, or env:NAME';
  if (d.rate_store && hasPassword(d.rate_store)) problems.rate_store = 'A URL with a password must be env:NAME';
  if (d.webhook_on && d.webhook_ref && !SECRET_REF.test(d.webhook_ref)) problems.webhook_ref = 'An env:NAME reference, never the secret';
  if (d.webhook_on && !d.webhook_ref && !settings.webhook_secret_set) problems.webhook_ref = 'Name the variable holding the secret';
  const ready = Object.keys(problems).length === 0;
  const shown = (key: string) => (tried ? problems[key] : undefined);

  const save = async () => {
    setTried(true);
    if (!ready) return;
    setSaving(true);
    const { webhook_on, webhook_ref, ...rest } = d;
    const done = await notify(api('/admin/console/guardrails/settings', 'PUT', {
      ...rest,
      rate_store: d.rate_store || null,
      rate_per_minute: Number(d.rate_per_minute) || 0,
      tokens_per_day: Number(d.tokens_per_day) || 0,
      webhook_secret: !webhook_on ? null : webhook_ref || 'keep',
    }), `${layer.title} settings saved`);
    setSaving(false);
    if (done !== undefined) onDone(true);
  };
  const text = (key: keyof Draft, label: string, placeholder: string, description?: string) => (
    <TextInput aria-label={label} placeholder={placeholder} description={description} error={shown(key)} value={String(d[key] ?? '')}
      onChange={(e) => set(key, e.currentTarget.value as never)} />
  );

  const dirty = JSON.stringify(d) !== JSON.stringify(start);
  useUnsavedWarning(dirty);

  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} aria-label={`${layer.title} settings`}>
      <Section title={<StageTitle step={step}>{layer.title}</StageTitle>} description="Changes apply at once and survive restarts."
        actions={(
          <Group gap="sm">
            {dirty && <Text size="sm" c="dimmed" role="status">{tried && !ready ? 'Fix the fields marked in red.' : 'Unsaved changes'}</Text>}
            <Button variant="default" disabled={saving} onClick={() => onDone(false)}>Cancel</Button>
            <Button type="submit" loading={saving} disabled={!dirty}>Save</Button>
          </Group>
        )}>
        <SettingGroup>
          {layer.id === 'authorization' && (
            <SettingRow title="Space policy" description={session.saas() ? 'Decided by your plan.' : 'Set before startup, in values.yaml and deploy/opa.'}>
              <Inline><Badge color="gray">{d.policy === 'opa' && d.opa_url ? 'Grants, then Open Policy Agent' : 'Grants'}</Badge></Inline>
            </SettingRow>
          )}
          {layer.id === 'request' && (
            <>
              <SettingRow title="Requests per minute" description="For each agent. 0 turns it off.">
                <NumberInput aria-label="Requests per minute" min={0} suffix="a minute" value={d.rate_per_minute}
                  onChange={(v) => set('rate_per_minute', Number(v) || 0)} />
              </SettingRow>
              <SettingRow title="Tokens per day" description="For each agent. 0 turns it off.">
                <NumberInput aria-label="Tokens per day" min={0} suffix="a day" value={d.tokens_per_day}
                  onChange={(v) => set('tokens_per_day', Number(v) || 0)} />
              </SettingRow>
              <SettingRow title="Shared counter store" description="Optional. Replicas then share one count.">
                {text('rate_store', 'Shared counter store', 'valkey://cache:6379/0')}
              </SettingRow>
              <SettingRow title="Require webhook signatures" description="Accept only signed pushes from sources.">
                <Inline><Switch aria-label="Require webhook signatures" checked={d.webhook_on} onChange={(e) => set('webhook_on', e.currentTarget.checked)} /></Inline>
              </SettingRow>
              {d.webhook_on && (
                <SettingRow title="Signing secret" description={settings.webhook_secret_set && !settings.webhook_secret
                  ? 'A secret is set. Leave empty to keep it.' : 'The variable holding the secret.'}>
                  {text('webhook_ref', 'Signing secret', 'env:WEBHOOK_SECRET')}
                </SettingRow>
              )}
            </>
          )}
        </SettingGroup>
      </Section>
    </form>
  );
}
