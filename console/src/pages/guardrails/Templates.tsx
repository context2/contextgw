// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Menu, Modal, Stack, Text, TextInput } from '@mantine/core';
import { ChevronDown, Plus } from '../../icons';
import { useState } from 'react';
import { type GuardrailTemplate, api, session } from '../../api';
import { Confirm, type ConfirmState, notify, useGo } from '../../ui';
import { displayName } from '../../ui/names';

// Ready-made chains: pick one to preview it in the Test box, then apply it
export function TemplateMenu({ templates, saved, onTry, onChanged }: {
  templates: GuardrailTemplate[]; saved: string[]; onTry: (t: GuardrailTemplate) => void; onChanged: () => void;
}) {
  const go = useGo();
  const [naming, setNaming] = useState(false);
  const [title, setTitle] = useState('');
  const [bestFor, setBestFor] = useState('');
  const saveOwn = async () => {
    const done = await notify(api('/admin/console/guardrails/templates', 'POST', { title: title.trim(), best_for: bestFor.trim(),
      description: 'Saved from the gateway chain.', guardrails: saved }), `Saved ${title.trim()}`);
    if (done) { setNaming(false); setTitle(''); setBestFor(''); onChanged(); }
  };
  const inUse = (t: GuardrailTemplate) => JSON.stringify(t.guardrails) === JSON.stringify(saved);
  return (
    <>
      <Menu position="bottom-end" width={340} withinPortal>
        <Menu.Target>
          <Button variant="default" rightSection={<ChevronDown size={13} />}>Templates</Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>Start from a ready-made chain</Menu.Label>
          {templates.map((t) => (
            <Menu.Item key={t.id} onClick={() => (t.missing.length > 0 ? (session.saas() ? undefined : go('marketplace', 'modules')) : onTry(t))}>
              <Text size="sm" fw={500}>{t.title}</Text>
              <Text size="xs" c="dimmed">
                {inUse(t) ? 'In use' : t.missing.length > 0 ? (session.saas() ? 'Not available yet' : `Needs the ${t.missing.join(' and ')} module`) : t.best_for || (t.custom ? 'Your own template' : `${t.guardrails.length} guardrails`)}
              </Text>
            </Menu.Item>
          ))}
          <Menu.Divider />
          <Menu.Item leftSection={<Plus size={13} />} disabled={!saved.length} onClick={() => setNaming(true)}>Save this chain as a template</Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <Modal opened={naming} onClose={() => setNaming(false)} title="Save the chain as a template">
        <Stack gap="sm">
          <TextInput label="Name" placeholder="Our support chain" value={title} onChange={(e) => setTitle(e.currentTarget.value)} data-autofocus />
          <TextInput label="Best for" placeholder="Support tickets" value={bestFor} onChange={(e) => setBestFor(e.currentTarget.value)} />
          <Text size="xs" c="dimmed">Saves the chain as it is now, {saved.length} guardrails in this order.</Text>
          <Group justify="flex-end" gap={8}>
            <Button variant="default" onClick={() => setNaming(false)}>Cancel</Button>
            <Button disabled={!title.trim()} onClick={saveOwn}>Save</Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}

// A template picked from the menu: what it changes, with the way to apply or drop it
export function Preview({ template: t, saved, onApplied, onClose }: {
  template: GuardrailTemplate; saved: string[]; onApplied: () => void; onClose: () => void;
}) {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const apply = () => setConfirm({
    title: `Apply ${t.title}?`, label: 'Apply',
    body: (
      <Stack gap="xs">
        <Text size="sm">The Content Chain becomes these {t.guardrails.length} guardrails, in this order, from the next response on:</Text>
        <ol className="template-steps">{t.guardrails.map((g) => <li key={g}>{displayName(g)}</li>)}</ol>
      </Stack>
    ),
    run: async () => {
      await notify(api('/admin/console/guardrails', 'PUT', { guardrails: t.guardrails }), `${t.title} applied`);
      onApplied();
    },
  });
  const remove = () => setConfirm({
    title: `Delete ${t.title}?`, label: 'Delete', danger: true, body: 'The template goes; the chain in use stays as it is.',
    run: async () => { await notify(api(`/admin/console/guardrails/templates/${encodeURIComponent(t.id)}`, 'DELETE'), `Deleted ${t.title}`); onApplied(); },
  });
  return (
    <div className="gr-preview" role="status">
      <div style={{ flex: 1, minWidth: 220 }}>
        <b>Previewing {t.title}</b>
        <Difference template={t.guardrails} saved={saved} />
        <ol className="tchain" aria-label="Guardrails in order">
          {t.guardrails.map((g) => <li key={g} data-new={!saved.includes(g) || undefined}>{displayName(g)}</li>)}
        </ol>
      </div>
      <Group gap={8} wrap="nowrap">
        {t.custom && <Button variant="subtle" color="gray" onClick={remove}>Delete</Button>}
        <Button variant="default" onClick={onClose}>Close</Button>
        <Button onClick={apply}>Apply</Button>
      </Group>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

// What applying a template changes: guardrails it adds and removes, against the chain in use
function Difference({ template, saved }: { template: string[]; saved: string[] }) {
  const added = template.filter((g) => !saved.includes(g));
  const removed = saved.filter((g) => !template.includes(g));
  if (!added.length && !removed.length) return <Text size="xs" c="dimmed">Same guardrails as now, in another order.</Text>;
  return (
    <Text size="xs" c="dimmed">
      {added.length > 0 && <>Adds {added.map(displayName).join(', ')}. </>}
      {removed.length > 0 && <>Removes {removed.map(displayName).join(', ')}.</>}
    </Text>
  );
}
