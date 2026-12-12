// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Badge, Button, Group, NumberInput, Stack, Switch, Text, TextInput } from '@mantine/core';
import { type ReactNode, useState } from 'react';
import { type GuardrailLayer, type SecuritySettings, api } from '../../api';
import { notify } from '../../ui';
import { Grants } from '../SpaceForm';

type Draft = Omit<SecuritySettings, 'webhook_secret_set' | 'webhook_secret'> & { webhook_on: boolean; webhook_ref: string };
const SECRET_REF = /^env:[A-Za-z_][A-Za-z0-9_]*$/;
const ENV_OR_URL = /^(env:[A-Za-z_][A-Za-z0-9_]*|(https?|valkey|redis|rediss):\/\/\S+)$/;
const hasPassword = (v: string) => /^[a-z]+:\/\/[^/@]*:[^/@]*@/i.test(v);

function FormSection({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="gr-section">
      <div>
        <b>{title}</b>
        {description && <p>{description}</p>}
      </div>
      <Stack gap="sm">{children}</Stack>
    </div>
  );
}

export function LayerForm({ layer, settings, onDone }: {
  layer: GuardrailLayer; settings: SecuritySettings; onDone: (changed: boolean) => void;
}) {
  const [d, setD] = useState<Draft>({ ...settings, webhook_on: settings.webhook_secret_set, webhook_ref: settings.webhook_secret ?? '' });
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD({ ...d, [key]: value });

  const problems: Record<string, string> = {};
  if (d.admin.length === 0) problems.admin = 'Keep at least one admin grant';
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
  const text = (key: keyof Draft, label: string, placeholder: string, description: string) => (
    <TextInput label={label} placeholder={placeholder} description={description} error={shown(key)} value={String(d[key] ?? '')}
      onChange={(e) => set(key, e.currentTarget.value as never)} />
  );

  return (
    <section className="gr-card beam" aria-label={`${layer.title} settings`}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <header className="gr-head">
          <div>
            <h2>{layer.title}</h2>
            <p>{layer.description} Changes apply at once and survive restarts.</p>
          </div>
        </header>
          {layer.id === 'authorization' && (
            <>
              <FormSection title="Space policy">
                <Group gap={8}>
                  <Badge color="gray" variant="light">{d.policy === 'opa' && d.opa_url ? 'Grants, then Open Policy Agent' : 'Grants'}</Badge>
                  <Text size="xs" c="dimmed">Set before startup in values.yaml and deploy/opa</Text>
                </Group>
              </FormSection>
              <FormSection title="Admin access" description="The gateway refuses a change that removes your own admin access.">
                <Grants label="Admin grants" value={d.admin} onChange={(v) => set('admin', v)} placeholder="group:admins"
                  required error={!!shown('admin')} />
              </FormSection>
            </>
          )}
          {layer.id === 'request' && (
            <>
              <FormSection title="Limits per agent">
                <Group grow align="flex-start">
                  <NumberInput label="Requests per minute" min={0} description="0 turns it off" value={d.rate_per_minute}
                    onChange={(v) => set('rate_per_minute', Number(v) || 0)} />
                  <NumberInput label="Tokens per day" min={0} thousandSeparator description="0 turns it off" value={d.tokens_per_day}
                    onChange={(v) => set('tokens_per_day', Number(v) || 0)} />
                </Group>
                {text('rate_store', 'Shared counter store', 'valkey://cache:6379/0', 'Optional. Valkey or Redis, so replicas share one count')}
              </FormSection>
              <FormSection title="Webhook signatures" description="Accept pushes to /cx/v1/hooks only with a valid signature.">
                <Switch label="Require signatures" checked={d.webhook_on} onChange={(e) => set('webhook_on', e.currentTarget.checked)} />
                {d.webhook_on && text('webhook_ref', 'Signing secret', 'env:WEBHOOK_SECRET',
                  settings.webhook_secret_set && !settings.webhook_secret
                    ? 'A secret is set. Leave empty to keep it.' : 'The environment variable holding the secret')}
              </FormSection>
            </>
          )}
        <div className="gr-savebar">
          <Text size="xs" c="dimmed">Settings for the {layer.title.toLowerCase()} layer</Text>
          <Group gap={8}>
            <Button variant="default" disabled={saving} onClick={() => onDone(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </Group>
        </div>
      </form>
    </section>
  );
}
