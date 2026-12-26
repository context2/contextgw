// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Inviting people into one of the tenant's organizations: they join it once they accept.
import { useState } from 'react';
import { api } from '../api';
import { Button, Select, TagsInput } from './kit';
import { CopyButton, Dialog } from '../ui';
import { BASE, consoleHref } from './context';
import { notice } from './notices';

export interface Invite { email: string; org: string; role: 'admin' | 'developer' | 'member'; invited_by: string; created_at: number; expires_at: number }

const EMAIL = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/;
const INVITE_ROLES = [
  { value: 'member', label: 'Member', description: 'Search what they may read' },
  { value: 'developer', label: 'Developer', description: 'Also manage spaces and agents' },
  { value: 'admin', label: 'Admin', description: 'Also manage people and settings' },
];
const split = (text: string) => text.split(/[\s,;]+/).map((t) => t.trim().toLowerCase()).filter(Boolean);
const MAX = 20;

export function InviteDialog({ opened, orgs, onClose, onSent }: {
  opened: boolean; orgs: { value: string; label: string }[]; onClose: () => void; onSent?: () => void;
}) {
  const [emails, setEmails] = useState<string[]>([]);
  const [typing, setTyping] = useState('');
  const [role, setRole] = useState('member');
  const [org, setOrg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chosen = org ?? orgs[0]?.value ?? null;
  const link = `${window.location.origin}${chosen ? `${BASE}/t/${encodeURIComponent(chosen)}/invite` : consoleHref('login')}`;
  const bad = emails.filter((e) => !EMAIL.test(e));
  const pending = typing.trim() ? split(typing) : [];
  const all = [...new Set([...emails, ...pending])];
  const ready = all.length > 0 && all.every((e) => EMAIL.test(e)) && !!chosen;
  const close = () => { if (busy) return; setEmails([]); setTyping(''); setError(''); onClose(); };
  const send = async () => {
    if (!ready || !chosen) return;
    setBusy(true);
    setError('');
    const failed: string[] = [];
    let reason = '';
    for (const email of all) {
      try { await api('/admin/console/invites', 'POST', { email, org_id: chosen, role }); } catch (e) { failed.push(email); reason = (e as Error).message; }
    }
    setBusy(false);
    const sent = all.length - failed.length;
    if (sent) {
      notice({ kind: 'success', text: sent === 1 ? `Sent 1 invitation` : `Sent ${sent} invitations` });
      onSent?.();
    }
    if (failed.length) {
      setEmails(failed);
      setTyping('');
      setError(failed.length === 1 ? `${failed[0]}: ${reason}` : `${failed.length} were not sent. ${reason}`);
      return;
    }
    setEmails([]);
    setTyping('');
    onClose();
  };
  return (
    <Dialog opened={opened} onClose={close} title="Invite People" busy={busy} error={error} footer={(
      <>
        <Button variant="default" disabled={busy} onClick={close}>Cancel</Button>
        <Button loading={busy} disabled={!ready} onClick={() => void send()}>Send Invitations</Button>
      </>
    )}>
      <TagsInput label="Emails" value={emails} placeholder={emails.length ? '' : 'name@example.com, another@example.com'}
        onChange={(v: string[]) => { setEmails([...new Set(v.flatMap(split))].slice(0, MAX)); setTyping(''); }}
        error={bad.length > 0 ? `${bad.length === 1 ? 'This is' : 'These are'} not an email address: ${bad.join(', ')}` : undefined}
        description="Press Enter or comma after each address." />
      {orgs.length > 1 && <Select label="Organization" data={orgs} value={chosen} onChange={setOrg} />}
      <Select label="Role" data={INVITE_ROLES.map((r) => ({ value: r.value, label: `${r.label}: ${r.description}` }))} value={role} onChange={(v: string | null) => v && setRole(v)} />
      <div className="text-[0.8125rem] text-kumo-subtle">
        They have 14 days to accept. Share the sign-in link:
        <div className="mt-1 flex items-center gap-2">
          <span className="mono min-w-0 flex-1 truncate">{link}</span>
          <CopyButton value={link} label="Copy link" />
        </div>
      </div>
    </Dialog>
  );
}
