// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Organizations as the gateway lists them, and the one form that creates or edits one: used by the Organizations page and onboarding.
import { Button, Group, Modal, Select, Stack, TextInput } from '@mantine/core';
import { useState } from 'react';
import { ApiError, api } from '../api';
import { toast } from '../ui';

export interface Org {
  org_id: string; name: string; description: string; parent: string | null; status: 'active' | 'suspended';
  managed: boolean; declared: boolean; spaces: number; document_count?: number; children: string[]; plan: { name?: string; id?: string };
  depth?: number; logo_url?: string; billing?: { status?: string; renews_at?: string | null; cancel_at?: string | null };
}
export interface OrgLimit { orgs: number | null; used: number; plan?: string | null }
export interface Orgs {
  orgs: Org[]; tree?: Org[]; current: string; default: string; managed: boolean; control_plane: string | null; platform: boolean;
  editable?: boolean; limit?: OrgLimit;
}
export interface Draft { org_id: string; name: string; description: string; parent: string | null; editing: boolean }

export const ROLE: Record<string, string> = { admin: 'Admin', developer: 'Developer', member: 'Member' };

/** One compact line of what an organization holds. */
export const usageLine = (o: Org) => [`${o.spaces} ${o.spaces === 1 ? 'space' : 'spaces'}`,
  ...(o.document_count !== undefined ? [`${o.document_count.toLocaleString()} docs`] : [])].join(' \u00b7 ');

export const HANDLE = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const ORGS_PATH = '/admin/console/orgs';

/** Every organization the caller reaches, parents first; an older gateway lists only the top ones. */
export const treeOf = (view: Orgs) => view.tree ?? view.orgs;
/** Whether one more organization would pass the plan's cap. */
export const atCap = (limit?: OrgLimit) => !!limit && limit.orgs !== null && limit.used >= limit.orgs;
/** "2 of 3 organizations", or nothing when the plan sets no cap. */
export const limitText = (limit?: OrgLimit) => (limit && limit.orgs !== null ? `${limit.used} of ${limit.orgs} organizations` : '');
export const capText = (limit?: OrgLimit) => (limit && limit.orgs !== null
  ? `Your main organization's plan${limit.plan ? ` (${limit.plan})` : ''} allows ${limit.orgs} organizations, itself included.` : '');

/** A handle from a name: lower case, digits and hyphens. */
export const handleOf = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** Save a draft; the plan's cap comes back as a warning, a taken handle as a hint to choose another. */
export async function saveOrg(draft: Draft): Promise<boolean> {
  const name = draft.name.trim();
  try {
    await api(ORGS_PATH, 'PUT', { org_id: draft.org_id, name, description: draft.description, parent: draft.parent });
    toast('success', draft.editing ? `Saved ${name}` : `Created ${name}`);
    return true;
  } catch (e) {
    const error = e as ApiError;
    if (error.code === 'quota_exceeded') toast('warning', error.message, 'Organization limit');
    else if (!draft.editing && error.code === 'not_found') toast('warning', `The handle ${draft.org_id} is taken. Choose another.`);
    else toast('error', error.message);
    return false;
  }
}

export function OrgDialog({ draft, onChange, onClose, onSaved, parents, topLevel }: {
  draft: Draft | null; onChange: (d: Draft) => void; onClose: () => void; onSaved: () => void;
  parents: { value: string; label: string }[]; topLevel: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const [typed, setTyped] = useState(false);  // once the handle is typed, the name no longer fills it
  const submit = async () => {
    if (!draft) return;
    setSaving(true);
    const done = await saveOrg(draft);
    setSaving(false);
    if (done) { setTyped(false); onSaved(); }
  };
  const close = () => { setTyped(false); onClose(); };
  return (
    <Modal opened={draft !== null} onClose={close} title={draft?.editing ? 'Edit organization' : 'New organization'}>
      {draft && (
        <Stack gap="sm">
          <TextInput label="Name" value={draft.name} data-autofocus maxLength={80}
            onChange={(e) => {
              const name = e.currentTarget.value;
              onChange({ ...draft, name, org_id: draft.editing || typed ? draft.org_id : handleOf(name) });
            }} />
          <TextInput label="Handle" description="Lowercase letters, digits, hyphens. Fixed later." value={draft.org_id} disabled={draft.editing}
            onChange={(e) => { setTyped(true); onChange({ ...draft, org_id: e.currentTarget.value }); }}
            error={draft.org_id && !HANDLE.test(draft.org_id) ? 'Not a valid handle' : undefined} />
          <Select label="Inside" data={parents} value={draft.parent} clearable={topLevel} placeholder="Top level"
            allowDeselect={topLevel} onChange={(v) => onChange({ ...draft, parent: v })} />
          <TextInput label="Description" value={draft.description} onChange={(e) => onChange({ ...draft, description: e.currentTarget.value })} />
          <Group justify="flex-end" gap={8}>
            <Button variant="default" onClick={close}>Cancel</Button>
            <Button loading={saving} disabled={!draft.name.trim() || !HANDLE.test(draft.org_id)} onClick={submit}>{draft.editing ? 'Save' : 'Create'}</Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
