// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Button, Group, Text, Tooltip } from '@mantine/core';
import { ChevronDown, ChevronUp, GripVertical, Plus, RotateCcw, Trash } from '../../icons';
import { type DragEvent, type ReactNode, useState } from 'react';
import { api } from '../../api';
import { Confirm, type ConfirmState, EmptyBlock, notify } from '../../ui';
import { displayName } from '../../ui/names';
import { PluginIcon } from '../../ui/PluginIcon';
import { LOCKED, CONTENT_DESCRIPTION } from './shared';

export function ContentChain({ chain, setChain, saved, dirty, about, onAdd, onSaved, templates }: {
  chain: string[]; setChain: (chain: string[]) => void; saved: string[]; dirty: boolean; about: (name: string) => string;
  onAdd: () => void; onSaved: () => void; templates: ReactNode;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const save = async () => {
    setSaving(true);
    await notify(api('/admin/console/guardrails', 'PUT', { guardrails: chain }), 'Content guardrails saved');
    setSaving(false);
    onSaved();
  };
  const move = (from: number, to: number) => {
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

  return (
    <section className="gr-card beam" aria-label="Content chain">
      <header className="gr-head">
        <div>
          <h2>Content chain<span>{chain.length}</span></h2>
          <p>{CONTENT_DESCRIPTION}</p>
        </div>
        <Group gap={8}>
          {templates}
          <Button leftSection={<Plus size={13} />} onClick={onAdd}>Add guardrail</Button>
        </Group>
      </header>
      {chain.length === 0 ? (
        <div className="gr-body">
          <EmptyBlock art="guardrails" title="No content guardrails"
            description="Responses leave the gateway unchecked. Add secrets redaction at least."
            action={<Button variant="default" leftSection={<Plus size={13} />} onClick={onAdd}>Add guardrail</Button>} />
        </div>
      ) : (
        <ol className="gr-steps">
          {chain.map((name, index) => (
            <li key={name} className="gr-step" draggable data-over={over === index && dragging !== null && dragging !== index || undefined}
              style={{ opacity: dragging === index ? 0.4 : 1 }}
              onDragStart={() => setDragging(index)} onDragOver={(e) => { e.preventDefault(); setOver(index); }}
              onDrop={drop(index)} onDragEnd={() => { setDragging(null); setOver(null); }}>
              <span className="grip" aria-hidden="true"><GripVertical size={15} /></span>
              <span className="gr-n" aria-label={`Step ${index + 1}`}>{index + 1}</span>
              <PluginIcon name={name} size={40} />
              <div className="gr-step-text">
                <Group gap={8}>
                  <Text size="sm" fw={600} truncate>{displayName(name)}</Text>
                  {!saved.includes(name) && <span className="gr-new">unsaved</span>}
                </Group>
                <p>{about(name)}</p>
              </div>
              <Group gap={0} wrap="nowrap">
                <ActionIcon aria-label={`Move ${displayName(name)} up`} disabled={index === 0} onClick={() => move(index, index - 1)}>
                  <ChevronUp size={15} />
                </ActionIcon>
                <ActionIcon aria-label={`Move ${displayName(name)} down`} disabled={index === chain.length - 1}
                  onClick={() => move(index, index + 1)}>
                  <ChevronDown size={15} />
                </ActionIcon>
                <Tooltip label={LOCKED.has(name) ? 'Always on: it can move, not be removed' : 'Remove'}>
                  <ActionIcon aria-label={`Remove ${displayName(name)}`} disabled={LOCKED.has(name)}
                    onClick={() => setChain(chain.filter((n) => n !== name))}>
                    <Trash size={14} />
                  </ActionIcon>
                </Tooltip>
              </Group>
            </li>
          ))}
        </ol>
      )}
      {dirty && (
        <div className="gr-savebar" role="status">
          <Text size="sm">Unsaved changes to the chain</Text>
          <Group gap={8}>
            <Button variant="subtle" color="gray" disabled={saving} leftSection={<RotateCcw size={13} />}
              onClick={() => setChain(saved)}>Discard</Button>
            <Button loading={saving} onClick={() => (chain.length === 0 ? setConfirm({
              title: 'Save with no content guardrails?', label: 'Save anyway', danger: true, run: save,
              body: 'Responses will leave the gateway without redaction or scanning.',
            }) : save())}>Save</Button>
          </Group>
        </div>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </section>
  );
}
