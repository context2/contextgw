// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Inviting people into one of the tenant's organizations: they join it once they accept.
import { Autocomplete, Box, Chip, MenuItem, TextField, Typography } from '@wso2/oxygen-ui';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Button, Select } from './kit';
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
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!opened) return; const t = window.setTimeout(() => field.current?.focus(), 120); return () => window.clearTimeout(t); }, [opened]);
  const chosen = org ?? orgs[0]?.value ?? null;
  const link = `${window.location.origin}${chosen ? `${BASE}/t/${encodeURIComponent(chosen)}/invite` : consoleHref('login')}`;
  const add = (text: string) => {
    const more = split(text);
    if (!more.length) return;
    setEmails((list) => [...new Set([...list, ...more])].slice(0, MAX));
    setTyping('');
  };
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
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.key === ',' || e.key === ';' || e.key === ' ') && typing.trim()) { e.preventDefault(); add(typing); }
  };
  return (
    <Dialog opened={opened} onClose={close} title="Invite people" busy={busy} error={error} footer={(
      <>
        <Button variant="default" disabled={busy} onClick={close}>Cancel</Button>
        <Button loading={busy} disabled={!ready} onClick={() => void send()}>Send invitations</Button>
      </>
    )}>
      <Autocomplete multiple freeSolo options={[]} value={emails} inputValue={typing} disableClearable
        onChange={(_, v) => { setEmails([...new Set((v as string[]).flatMap(split))].slice(0, MAX)); setTyping(''); }}
        onInputChange={(_, v, why) => { if (why === 'input') { if (/[,;\s]$/.test(v)) add(v); else setTyping(v); } }}
        onBlur={() => add(typing)} onKeyDown={onKey}
        renderValue={(value, getItemProps) => (value as string[]).map((email, index) => {
          const { key, ...item } = getItemProps({ index });
          const ok = EMAIL.test(email);
          return <Chip key={key} {...item} size="small" label={email} color={ok ? 'default' : 'error'} variant={ok ? 'filled' : 'outlined'} aria-invalid={!ok || undefined} />;
        })}
        renderInput={(params) => (
          <TextField {...params} inputRef={field} size="small" label="Emails" labelPlacement="top" placeholder={emails.length ? '' : 'name@example.com, another@example.com'}
            error={bad.length > 0} helperText={bad.length ? `${bad.length === 1 ? 'This is' : 'These are'} not an email address: ${bad.join(', ')}` : 'Press Enter or comma after each address.'} />
        )} />
      {orgs.length > 1 && <Select label="Organization" data={orgs} value={chosen} onChange={setOrg} />}
      <TextField select size="small" label="Role" labelPlacement="top" value={role} onChange={(e) => setRole(e.target.value)} fullWidth
        slotProps={{ select: { renderValue: (v) => INVITE_ROLES.find((r) => r.value === v)?.label ?? String(v) } }}>
        {INVITE_ROLES.map((r) => (
          <MenuItem key={r.value} value={r.value} sx={{ display: 'block', py: 1 }}>
            <Typography sx={{ fontSize: '0.875rem', fontWeight: 500 }}>{r.label}</Typography>
            <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{r.description}</Typography>
          </MenuItem>
        ))}
      </TextField>
      <Box sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>
        They have 14 days to accept. Share the sign-in link:
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5 }}>
          <Box component="span" className="mono" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{link}</Box>
          <CopyButton value={link} label="Copy link" />
        </Box>
      </Box>
    </Dialog>
  );
}
