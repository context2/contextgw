// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Invitations sent to the signed-in person: the notice under the top bar, the list to review them, and the answers.
import { ActionIcon, Alert, Anchor, Badge, Button, Modal, Popover, Tooltip } from './kit';
import { type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { type Invitation, consoleCall, session, switchTo, useApi } from '../api';
import { Check, Mail, X } from '../icons';
import { useClaims } from '../live';
import { Navigation } from './context';
import { NameAvatar } from './NameAvatar';
import { goToTab } from './PageTabs';
import { notice } from './notices';
import { ROLE } from './OrgDialog';

const CHANGED = 'contextgw:invitations';
const DAY = 86_400_000;

/** The invitations waiting for the signed-in person, read again when one arrives or is answered anywhere. */
export function useInvitations(enabled = true) {
  const claims = useClaims();
  const list = useApi<{ invitations: Invitation[] }>(enabled ? '/console/invitations' : null);
  const { refresh } = list;
  useEffect(() => { if (claims) refresh(); }, [claims, refresh]);
  useEffect(() => { window.addEventListener(CHANGED, refresh); return () => window.removeEventListener(CHANGED, refresh); }, [refresh]);
  return list;
}

export const expired = (i: Invitation) => i.expires_at * 1000 <= Date.now();
const soon = (i: Invitation) => !expired(i) && i.expires_at * 1000 - Date.now() < 2 * DAY;

/** Expires in 6 days, Expires in 9 hours, Expired. */
export function expiry(i: Invitation): string {
  const ms = i.expires_at * 1000 - Date.now();
  if (ms <= 0) return 'Expired';
  const days = Math.floor(ms / DAY);
  if (days >= 1) return `Expires in ${days} ${days === 1 ? 'day' : 'days'}`;
  const hours = Math.max(1, Math.floor(ms / 3_600_000));
  return `Expires in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/** 3 hours ago, yesterday, 12 days ago. */
export function ago(seconds?: number | null): string {
  if (!seconds) return '';
  const s = Math.round(seconds - Date.now() / 1000);
  const fmt = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]] as const) {
    if (Math.abs(s) >= size) return fmt.format(Math.round(s / size), unit);
  }
  return 'just now';
}

export const inviter = (i: Invitation) => i.invited_by_name ?? i.invited_by ?? i.tenant_name ?? 'Someone';
export const roleOf = (i: Invitation) => ROLE[i.role] ?? i.role;

/** Accept or decline; an accepted one offers to switch to its organization at once. */
export async function answer(i: Invitation, verb: 'accept' | 'decline'): Promise<boolean> {
  try {
    await consoleCall(`invitations/${verb}`, { org_id: i.org_id });
  } catch (e) {
    notice({ kind: 'error', text: (e as Error).message });
    return false;
  }
  if (verb === 'accept') {
    notice({ kind: 'success', text: `You joined ${i.name}`, action: { label: `Switch to ${i.name}`, run: () => void switchTo(i.org_id) } });
  } else {
    notice({ kind: 'info', text: `Declined the invitation to ${i.name}` });
  }
  await session.load();
  window.dispatchEvent(new Event(CHANGED));
  window.dispatchEvent(new Event('contextgw:claims'));
  return true;
}

export function RoleChip({ role }: { role: string }) {
  return <Badge variant="outline">{role}</Badge>;
}

/** A decline that asks first, in a small popover by the button. */
function DeclineConfirm({ open, onOpen, name, onConfirm, children }: { open: boolean; onOpen: (o: boolean) => void; name: string; onConfirm: () => void; children: ReactNode }) {
  return (
    <Popover opened={open} onChange={onOpen} width={280} position="bottom-end">
      <Popover.Target>{children}</Popover.Target>
      <Popover.Dropdown role="alertdialog" aria-label="Decline this invitation?" p="md">
        <p className="m-0 text-sm font-semibold text-kumo-default">Decline this invitation?</p>
        <p className="m-0 mt-1 text-[0.8125rem] text-kumo-subtle">You will not join {name}. They can invite you again.</p>
        <div className="mt-3 flex justify-end gap-2">
          <Button size="xs" variant="default" onClick={() => onOpen(false)}>Cancel</Button>
          <Button size="xs" color="red" onClick={onConfirm}>Decline</Button>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}

function InvitationCard({ i }: { i: Invitation }) {
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [asking, setAsking] = useState(false);
  const [gone, setGone] = useState(false);
  const run = async (verb: 'accept' | 'decline') => {
    setAsking(false);
    setBusy(verb);
    if (await answer(i, verb)) setGone(true);
    setBusy(null);
  };
  const late = expired(i);
  const by = i.invited_by_name && i.invited_by ? `${i.invited_by_name} (${i.invited_by})` : inviter(i);
  const when = ago(i.created_at);
  if (gone) return null;
  return (
    <li className="mb-3 flex list-none flex-wrap items-start gap-4 rounded-xl border border-kumo-hairline p-4 sm:flex-nowrap">
      <NameAvatar name={i.name} kind="org" size={40} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="m-0 text-[0.9375rem] font-semibold text-kumo-default">{i.name}</h3>
          <RoleChip role={roleOf(i)} />
        </div>
        <p className="m-0 mt-0.5 text-[0.8125rem] text-kumo-subtle [overflow-wrap:anywhere]">Invited by {by}{when ? `, ${when}` : ''}</p>
        <p className={`m-0 mt-1 text-xs ${soon(i) ? 'font-medium text-kumo-warning' : 'text-kumo-subtle'}`}>{expiry(i)}</p>
      </div>
      <div className="flex w-full items-center gap-2 self-stretch sm:w-auto sm:self-center [&>*]:flex-1 sm:[&>*]:flex-none">
        <DeclineConfirm open={asking} onOpen={setAsking} name={i.name} onConfirm={() => void run('decline')}>
          <Button variant="default" size="xs" disabled={!!busy} loading={busy === 'decline'}>Decline</Button>
        </DeclineConfirm>
        <Button size="xs" disabled={late || !!busy} loading={busy === 'accept'} onClick={() => void run('accept')}>Accept</Button>
      </div>
    </li>
  );
}

/** Every invitation, as cards in a dialog. */
function InvitationsDialog({ open, onClose, rows }: { open: boolean; onClose: () => void; rows: Invitation[] }) {
  const ordered = [...rows].sort((a, b) => Number(expired(a)) - Number(expired(b)) || a.expires_at - b.expires_at);
  return (
    <Modal opened={open} onClose={onClose} size="lg" title={<span className="inline-flex items-center gap-2">Invitations <Badge variant="outline">{rows.length}</Badge></span>}>
      {ordered.length ? (
        <ul className="m-0 p-0">{ordered.map((i) => <InvitationCard key={i.org_id} i={i} />)}</ul>
      ) : (
        <div className="py-12 text-center">
          <span aria-hidden="true" className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-kumo-tint text-kumo-subtle"><Mail size={24} /></span>
          <h3 className="m-0 text-[0.9375rem] font-semibold text-kumo-default">No pending invitations</h3>
          <p className="m-0 mt-1 text-[0.8125rem] text-kumo-subtle">Invitations to organizations appear here.</p>
        </div>
      )}
    </Modal>
  );
}

// Shown on every page while someone has invitations to answer: the message on the left, the answers in the right corner
export function InvitationBanner() {
  useClaims();
  const go = useContext(Navigation);
  const waiting = (session.claims().invitations ?? 0) > 0;
  const list = useInvitations(waiting || !!session.claims().tenant);
  const rows = list.data?.invitations ?? [];
  const open = rows.filter((i) => !expired(i));
  const [reviewing, setReviewing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const first = open[0];
  const run = useCallback(async (verb: 'accept' | 'decline') => {
    if (!first) return;
    setAsking(false);
    setBusy(verb);
    await answer(first, verb);
    setBusy(null);
  }, [first]);
  const dialog = <InvitationsDialog open={reviewing} onClose={() => setReviewing(false)} rows={rows} />;
  if (!first) return dialog;
  const several = rows.length > 1;
  const text = `${first.invited_by_name ?? first.invited_by ?? first.tenant_name ?? 'Someone'} invited you to ${first.name}.`;
  return (
    <div className="invite-banner mx-4 mt-4 sm:mx-6">
      <Alert color="blue" icon={<Mail size={20} />} action={(
        <span className="flex flex-wrap items-center justify-end gap-2">
          <Anchor component="button" size="sm" onClick={() => (several ? setReviewing(true) : goToTab(go, 'account', 'organizations'))}>{several ? `All Invitations (${rows.length})` : 'All Invitations'}</Anchor>
          <DeclineConfirm open={asking} onOpen={setAsking} name={first.name} onConfirm={() => void run('decline')}>
            <Button size="xs" variant="default" disabled={!!busy} loading={busy === 'decline'}>Decline</Button>
          </DeclineConfirm>
          <Button size="xs" disabled={!!busy} loading={busy === 'accept'} onClick={() => void run('accept')}>Accept</Button>
        </span>
      )}>{text}</Alert>
      {dialog}
    </div>
  );
}

/** Accept and decline as icon buttons, for a row in a table. */
export function AnswerButtons({ i }: { i: Invitation }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const late = expired(i);
  const run = async (verb: 'accept' | 'decline') => { setAsking(false); setBusy(true); await answer(i, verb); setBusy(false); };
  return (
    <div className="flex w-full justify-end gap-1">
      <Tooltip label={late ? 'Expired' : 'Accept'}>
        <ActionIcon size="xs" aria-label={`Accept the invitation to ${i.name}`} disabled={late || busy} onClick={() => void run('accept')}><Check size={16} /></ActionIcon>
      </Tooltip>
      <DeclineConfirm open={asking} onOpen={setAsking} name={i.name} onConfirm={() => void run('decline')}>
        <Tooltip label="Decline"><ActionIcon size="xs" aria-label={`Decline the invitation to ${i.name}`} disabled={busy}><X size={16} /></ActionIcon></Tooltip>
      </DeclineConfirm>
    </div>
  );
}
