// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Badge, Button, Checkbox, Group, NumberInput, Stack, Switch, TagsInput, Text } from '@mantine/core';
import { type DragEvent, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, GripVertical, Lock, RotateCcw } from '../../icons';
import { api } from '../../api';
import { Confirm, type ConfirmState, Page, notify, useGo } from '../../ui';
import { PluginIcon } from '../../ui/PluginIcon';
import { ADMIN_ONLY, type CatalogItem, type ChainItem, ORG_PATH, type OrgGuardrails, type Param } from './org';

const CHOICE_LABELS: Record<string, string> = { iban: 'Bank account numbers', email: 'Email addresses', phone: 'Phone numbers', card: 'Card numbers', ssn: 'Social security numbers' };

// A setting's problem in plain words, or nothing when it is fine
function problemOf(spec: Param, value: unknown): string | undefined {
  if (spec.kind === 'number') {
    const n = typeof value === 'number' ? value : NaN;
    return Number.isInteger(n) && n >= (spec.low ?? 0) && n <= (spec.high ?? Infinity) ? undefined
      : `A whole number from ${(spec.low ?? 0).toLocaleString()} to ${(spec.high ?? 0).toLocaleString()}.`;
  }
  const list = Array.isArray(value) ? value : [];
  if (spec.kind === 'choices') return list.length ? undefined : 'Pick at least one.';
  return spec.high != null && list.length > spec.high ? `Up to ${spec.high} entries.` : undefined;
}

// Which checks run on the organization's answers, in what order, and how each is set
export function OrgChain({ data, onSaved }: { data: OrgGuardrails; onSaved: () => void }) {
  const go = useGo();
  const [chain, setChain] = useState<ChainItem[]>(data.chain);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const saved = JSON.stringify(data.chain);
  const dirty = JSON.stringify(chain) !== saved;
  // A live refresh fills the list again only while nothing is being edited
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => { if (!dirty) setChain(data.chain); }, [saved]);
  const edit = data.can_edit;
  const catalog = (id: string): CatalogItem | undefined => data.catalog.find((c) => c.id === id);
  const problems = chain.flatMap((item) => (item.on ? (catalog(item.id)?.params ?? []).map((s) => problemOf(s, item.params[s.key])).filter(Boolean) : []));

  const move = (from: number, to: number) => {
    if (to < 0 || to >= chain.length) return;
    const next = [...chain];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setChain(next);
  };
  const drop = (to: number) => (e: DragEvent) => {
    e.preventDefault();
    if (dragging !== null && dragging !== to) move(dragging, to);
    setDragging(null);
    setOver(null);
  };
  const update = (index: number, item: ChainItem) => setChain(chain.map((c, i) => (i === index ? item : c)));
  const save = async () => {
    if (problems.length) return;
    setSaving(true);
    const done = await notify(api(`${ORG_PATH}/chain`, 'PUT', { chain }), 'Content chain saved');
    setSaving(false);
    if (done !== undefined) onSaved();
  };
  const reset = async () => {
    const done = await notify(api<OrgGuardrails>(`${ORG_PATH}/reset`, 'POST', { part: 'chain' }), 'Content chain reset');
    if (done !== undefined) { setChain(done.chain); onSaved(); }
  };
  const on = chain.filter((c) => c.on).length;

  return (
    <Page title="Content Chain" description="Choose checks for every answer, in order."
      crumbs={[{ label: 'Guardrails', to: ['guardrails'] }, { label: 'Content chain' }]}
      actions={edit && data.custom.chain ? (
        <Button variant="default" leftSection={<RotateCcw size={13} />} onClick={() => setConfirm({
          title: 'Reset the content chain?', label: 'Reset', run: reset,
          body: 'Answers go back to the standard checks.',
        })}>Reset to defaults</Button>
      ) : undefined}>
      {!edit && <Text size="sm" c="dimmed">{ADMIN_ONLY}</Text>}
      <form className="gr-card" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-label="Content chain">
        <header className="gr-head">
          <div>
            <h2>Content chain<span>{on}</span></h2>
            <p>Checks run top to bottom on every answer.</p>
          </div>
        </header>
        <ol className="gr-steps">
          {chain.map((item, index) => {
            const about = catalog(item.id);
            if (!about) return null;
            return (
              <li key={item.id} className="gr-step" draggable style={{ opacity: dragging === index ? 0.4 : item.on ? 1 : 0.7, alignItems: 'flex-start' }}
                data-over={(over === index && dragging !== null && dragging !== index) || undefined}
                onDragStart={(e) => (edit ? setDragging(index) : e.preventDefault())} onDragOver={(e) => { e.preventDefault(); setOver(index); }}
                onDrop={drop(index)} onDragEnd={() => { setDragging(null); setOver(null); }}>
                {edit && <span className="grip" aria-hidden="true"><GripVertical size={15} /></span>}
                <span className="gr-n" aria-label={`Step ${index + 1}`}>{index + 1}</span>
                <PluginIcon name={item.id} size={40} />
                <div className="gr-step-text">
                  <Group gap={8}>
                    <Text size="sm" fw={600}>{about.title}</Text>
                    {about.locked && <Badge color="gray" variant="light" leftSection={<Lock size={11} />}>Always on</Badge>}
                  </Group>
                  <p>{about.description}</p>
                  {item.on && about.params.length > 0 && (
                    <Stack gap="xs" mt="sm">
                      {about.params.map((spec) => (
                        <Setting key={spec.key} spec={spec} value={item.params[spec.key]} disabled={!edit}
                          error={problemOf(spec, item.params[spec.key])}
                          onChange={(value) => update(index, { ...item, params: { ...item.params, [spec.key]: value } })} />
                      ))}
                    </Stack>
                  )}
                </div>
                <Group gap={4} wrap="nowrap">
                  {edit && (
                    <>
                      <ActionIcon variant="subtle" color="gray" aria-label={`Move ${about.title} up`} disabled={index === 0} onClick={() => move(index, index - 1)}>
                        <ChevronUp size={15} />
                      </ActionIcon>
                      <ActionIcon variant="subtle" color="gray" aria-label={`Move ${about.title} down`} disabled={index === chain.length - 1}
                        onClick={() => move(index, index + 1)}>
                        <ChevronDown size={15} />
                      </ActionIcon>
                    </>
                  )}
                  <Switch checked={item.on} disabled={!edit || about.locked} aria-label={`${about.title} on`}
                    onChange={(e) => update(index, { ...item, on: e.currentTarget.checked })} />
                </Group>
              </li>
            );
          })}
          {data.platform_checks && (
            <li className="gr-step">
              <span className="gr-n" aria-hidden="true">+</span>
              <PluginIcon name="chip" size={40} />
              <div className="gr-step-text">
                <Text size="sm" fw={600}>Platform checks</Text>
                <p>Further checks that always run last.</p>
              </div>
              <Badge color="gray" variant="light" leftSection={<Lock size={11} />}>Always on</Badge>
            </li>
          )}
        </ol>
        {edit && (
          <div className="gr-savebar" role="status">
            <Text size="sm" c={problems.length ? 'red' : 'dimmed'}>
              {problems.length ? 'Fix the settings marked in red.' : dirty ? 'Unsaved changes' : 'All changes saved'}
            </Text>
            <Group gap={8}>
              <Button variant="default" disabled={saving} onClick={() => (dirty ? setChain(data.chain) : go('guardrails'))}>
                {dirty ? 'Discard' : 'Back'}
              </Button>
              <Button type="submit" loading={saving} disabled={!dirty || problems.length > 0}>Save</Button>
            </Group>
          </div>
        )}
      </form>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function Setting({ spec, value, disabled, error, onChange }: {
  spec: Param; value: unknown; disabled: boolean; error?: string; onChange: (value: unknown) => void;
}) {
  if (spec.kind === 'number') {
    return (
      <NumberInput label={spec.label} description={spec.description} min={spec.low ?? undefined} max={spec.high ?? undefined} maw={260}
        allowDecimal={false} allowNegative={false} thousandSeparator disabled={disabled} error={error}
        value={typeof value === 'number' ? value : ''} onChange={(v) => onChange(v === '' ? null : Number(v))} />
    );
  }
  const list = Array.isArray(value) ? (value as string[]) : [];
  if (spec.kind === 'choices') {
    return (
      <Checkbox.Group label={spec.label} description={spec.description} value={list} error={error} onChange={onChange}>
        <Group gap="md" mt={6}>
          {spec.choices.map((c) => <Checkbox key={c} value={c} label={CHOICE_LABELS[c] ?? c} disabled={disabled} />)}
        </Group>
      </Checkbox.Group>
    );
  }
  return (
    <TagsInput label={spec.label} description={spec.description} value={list} disabled={disabled} error={error} clearable
      placeholder="Type and press Enter" onChange={onChange} />
  );
}
