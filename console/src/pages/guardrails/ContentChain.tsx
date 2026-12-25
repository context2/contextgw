// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Badge, Button, DirtyActions, Tooltip } from '../../ui/kit';
import { ChevronDown, ChevronUp, Trash } from '../../icons';
import { type DragEvent, type ReactNode, useState } from 'react';
import { api } from '../../api';
import { Confirm, type ConfirmState, EmptyBlock, Section, notify } from '../../ui';
import { CheckList, CheckRow } from '../../ui/CheckRows';
import { displayName } from '../../ui/names';
import { PluginIcon } from '../../ui/PluginIcon';
import { LOCKED, CONTENT_DESCRIPTION } from './shared';

export function ContentChain({ chain, setChain, saved, about, templates }: {
  chain: string[]; setChain: (chain: string[]) => void; saved: string[]; about: (name: string) => string; templates: ReactNode;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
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
    <Section title="Content chain" description={CONTENT_DESCRIPTION} actions={templates}>
      {chain.length === 0 ? (
        <EmptyBlock art="guardrails" title="No guardrails on" description="Switch on secrets redaction first."
          action={<Button variant="default" onClick={() => setChain(['secrets-redaction'])}>Turn on redaction</Button>} />
      ) : (
        <CheckList label="Content chain">
          {chain.map((name, index) => (
            <CheckRow key={name} step={index + 1} icon={<PluginIcon name={name} size={36} />} title={displayName(name)} description={about(name)}
              chip={!saved.includes(name) ? <Badge color="yellow">Unsaved</Badge> : LOCKED.has(name) ? <Badge color="gray">Always on</Badge> : undefined}
              rowProps={{
                draggable: true,
                style: { opacity: dragging === index ? 0.4 : 1, cursor: 'grab',
                  boxShadow: over === index && dragging !== null && dragging !== index ? 'inset 0 2px 0 var(--oxygen-palette-primary-main)' : undefined },
                onDragStart: () => setDragging(index), onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(index); },
                onDrop: drop(index), onDragEnd: () => { setDragging(null); setOver(null); },
              }}
              end={(
                <>
                  <ActionIcon aria-label={`Move ${displayName(name)} up`} disabled={index === 0} onClick={() => move(index, index - 1)}>
                    <ChevronUp size={16} />
                  </ActionIcon>
                  <ActionIcon aria-label={`Move ${displayName(name)} down`} disabled={index === chain.length - 1}
                    onClick={() => move(index, index + 1)}>
                    <ChevronDown size={16} />
                  </ActionIcon>
                  <Tooltip label={LOCKED.has(name) ? 'Always on. It can move, not be removed.' : 'Remove'}>
                    <span>
                      <ActionIcon aria-label={`Remove ${displayName(name)}`} disabled={LOCKED.has(name)}
                        onClick={() => setChain(chain.filter((n) => n !== name))}>
                        <Trash size={16} />
                      </ActionIcon>
                    </span>
                  </Tooltip>
                </>
              )} />
          ))}
        </CheckList>
      )}
    </Section>
  );
}

// The chain's Save and Discard, for the page header; saving an empty chain asks first
export function ChainSaveActions({ chain, setChain, saved, dirty, onSaved }: {
  chain: string[]; setChain: (chain: string[]) => void; saved: string[]; dirty: boolean; onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const save = async () => {
    setSaving(true);
    await notify(api('/admin/console/guardrails', 'PUT', { guardrails: chain }), 'Content guardrails saved');
    setSaving(false);
    onSaved();
  };
  return (
    <>
      <DirtyActions dirty={dirty} saving={saving} onDiscard={() => setChain(saved)}
        onSave={() => (chain.length === 0 ? setConfirm({
          title: 'Save with no content guardrails?', label: 'Save anyway', danger: true, run: save,
          body: 'Responses will leave the gateway without redaction or scanning.',
        }) : save())} />
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}
