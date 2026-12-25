// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Invitations sent to the signed-in person: the notice under the top bar, the list to review them, and the answers.
import {
  Alert, Box, Button, Chip, Collapse, Dialog, DialogContent, DialogTitle, IconButton, Link, Popover, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import { useCallback, useContext, useEffect, useState } from 'react';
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
    notice({ kind: 'success', text: `You joined ${i.name}`, action: { label: `Switch to ${i.name}`, run: () => void switchTo(i.org_id, i.name) } });
  } else {
    notice({ kind: 'info', text: `Declined the invitation to ${i.name}` });
  }
  await session.load();
  window.dispatchEvent(new Event(CHANGED));
  window.dispatchEvent(new Event('contextgw:claims'));
  return true;
}

export function RoleChip({ role }: { role: string }) {
  return <Chip size="small" variant="outlined" label={role} sx={{ height: 22, fontSize: '0.75rem', fontWeight: 500, borderColor: 'divider', '& .MuiChip-label': { px: 1 } }} />;
}

/** A decline that asks first, in a small popover by the button. */
export function DeclineConfirm({ anchor, name, onCancel, onConfirm }: { anchor: HTMLElement | null; name: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Popover open={!!anchor} anchorEl={anchor} onClose={onCancel} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { role: 'alertdialog', 'aria-labelledby': 'decline-title', 'aria-describedby': 'decline-body', sx: { mt: 0.75, p: 2, width: 280, maxWidth: 'calc(100vw - 24px)',
        bgcolor: 'var(--surface-card-raised)', backgroundImage: 'none', backdropFilter: 'none', border: 1, borderColor: 'divider', borderRadius: 2.5, boxShadow: '0 12px 32px rgb(0 0 0 / 16%)' } } as never }}>
      <Typography id="decline-title" sx={{ fontSize: '0.875rem', fontWeight: 600 }}>Decline this invitation?</Typography>
      <Typography id="decline-body" sx={{ fontSize: '0.8125rem', color: 'text.secondary', mt: 0.5 }}>You will not join {name}. They can invite you again.</Typography>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 1.5 }}>
        <Button size="small" variant="outlined" onClick={onCancel} autoFocus>Cancel</Button>
        <Button size="small" variant="contained" color="error" onClick={onConfirm}>Decline</Button>
      </Box>
    </Popover>
  );
}

function InvitationCard({ i }: { i: Invitation }) {
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [asking, setAsking] = useState<HTMLElement | null>(null);
  const [gone, setGone] = useState(false);
  const run = async (verb: 'accept' | 'decline') => {
    setAsking(null);
    setBusy(verb);
    if (await answer(i, verb)) setGone(true);
    setBusy(null);
  };
  const late = expired(i);
  const by = i.invited_by_name && i.invited_by ? `${i.invited_by_name} (${i.invited_by})` : inviter(i);
  const when = ago(i.created_at);
  return (
    <Collapse in={!gone} unmountOnExit component="li" sx={{ listStyle: 'none' }}>
      <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', p: 2, border: 1, borderColor: 'divider', borderRadius: 3, mb: 1.5,
        flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
        <NameAvatar name={i.name} kind="org" size={40} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography component="h3" sx={{ fontSize: '0.9375rem', fontWeight: 600 }}>{i.name}</Typography>
            <RoleChip role={roleOf(i)} />
          </Box>
          <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary', mt: 0.25, overflowWrap: 'anywhere' }}>
            Invited by {by}{when ? `, ${when}` : ''}
          </Typography>
          <Typography sx={(t) => ({ fontSize: '0.75rem', mt: 0.5, fontWeight: soon(i) ? 500 : 400, color: soon(i) ? (t.vars ?? t).palette.warning.dark : (t.vars ?? t).palette.text.secondary,
            ...(soon(i) ? t.applyStyles('dark', { color: (t.vars ?? t).palette.warning.light }) : {}) })}>{expiry(i)}</Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', alignSelf: { xs: 'stretch', sm: 'center' }, width: { xs: '100%', sm: 'auto' }, '& > *': { flex: { xs: 1, sm: 'none' } } }}>
          <Button variant="outlined" size="small" disabled={!!busy} loading={busy === 'decline'} onClick={(e) => setAsking(e.currentTarget)}
            aria-haspopup="dialog">Decline</Button>
          <Button variant="contained" size="small" disabled={late || !!busy} loading={busy === 'accept'} onClick={() => void run('accept')}>Accept</Button>
        </Box>
      </Box>
      <DeclineConfirm anchor={asking} name={i.name} onCancel={() => setAsking(null)} onConfirm={() => void run('decline')} />
    </Collapse>
  );
}

/** Every invitation, as cards in a dialog. */
export function InvitationsDialog({ open, onClose, rows }: { open: boolean; onClose: () => void; rows: Invitation[] }) {
  const ordered = [...rows].sort((a, b) => Number(expired(a)) - Number(expired(b)) || a.expires_at - b.expires_at);
  return (
    <Dialog open={open} onClose={onClose} fullWidth aria-labelledby="invitations-title"
      slotProps={{ paper: { sx: { maxWidth: 640, borderRadius: { xs: 0, sm: 4 }, bgcolor: 'var(--surface-card-raised)', backgroundImage: 'none', m: { xs: 0, sm: 4 },
        width: { xs: '100%', sm: 'calc(100% - 64px)' }, maxHeight: { xs: '100%', sm: 'calc(100% - 64px)' }, height: { xs: '100%', sm: 'auto' } } } }}>
      <DialogTitle id="invitations-title" component="div" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, pr: 1.5 }}>
        <Typography component="h2" sx={{ fontSize: '1.125rem', fontWeight: 600 }}>Invitations</Typography>
        <Chip size="small" label={rows.length} sx={{ height: 22, fontWeight: 500 }} aria-label={`${rows.length} invitations`} />
        <IconButton aria-label="Close" onClick={onClose} size="small" sx={{ ml: 'auto' }}><X size={18} /></IconButton>
      </DialogTitle>
      <DialogContent sx={{ pb: 2 }}>
        {ordered.length ? (
          <Box component="ul" sx={{ m: 0, p: 0 }}>{ordered.map((i) => <InvitationCard key={i.org_id} i={i} />)}</Box>
        ) : (
          <Box sx={{ textAlign: 'center', py: 6 }}>
            <Box aria-hidden="true" sx={{ width: 48, height: 48, borderRadius: '14px', display: 'grid', placeItems: 'center', bgcolor: 'action.hover', color: 'text.secondary', mx: 'auto', mb: 1.5 }}>
              <Mail size={24} />
            </Box>
            <Typography component="h3" sx={{ fontSize: '0.9375rem', fontWeight: 600 }}>No pending invitations</Typography>
            <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary', mt: 0.5 }}>Invitations to organizations appear here.</Typography>
          </Box>
        )}
      </DialogContent>
    </Dialog>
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
  const [asking, setAsking] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const first = open[0];
  const run = useCallback(async (verb: 'accept' | 'decline') => {
    if (!first) return;
    setAsking(null);
    setBusy(verb);
    await answer(first, verb);
    setBusy(null);
  }, [first]);
  const dialog = <InvitationsDialog open={reviewing} onClose={() => setReviewing(false)} rows={rows} />;
  if (!first) return dialog;
  const several = rows.length > 1;
  const text = `${first.invited_by_name ?? first.invited_by ?? first.tenant_name ?? 'Someone'} invited you to ${first.name}.`;
  return (
    <>
      <Alert severity="info" icon={<Mail size={20} />} className="invite-banner"
        sx={{ mx: { xs: 2, sm: 3 }, mt: 2, alignItems: 'center', border: 0, boxShadow: 'none', borderRadius: 'var(--radius-nested, 12px)', '& .MuiAlert-message': { flex: 1, minWidth: 0, py: 0.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: { xs: 1.5, sm: 2 } }}>
          <Box component="span" sx={{ flex: '1 1 260px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={text}>{text}</Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ml: 'auto', flexWrap: 'wrap', justifyContent: 'flex-end', width: { xs: '100%', sm: 'auto' } }}>
            <Link component="button" type="button" variant="body2" color="text.secondary" underline="hover" sx={{ mr: 1 }} aria-haspopup={several ? 'dialog' : undefined}
              onClick={() => (several ? setReviewing(true) : goToTab(go, 'account', 'organizations'))}>{several ? `All invitations (${rows.length})` : 'All invitations'}</Link>
            <Button size="small" variant="outlined" disabled={!!busy} loading={busy === 'decline'} aria-haspopup="dialog" onClick={(e) => setAsking(e.currentTarget)}>Decline</Button>
            <Button size="small" variant="contained" disabled={!!busy} loading={busy === 'accept'} onClick={() => void run('accept')}>Accept</Button>
          </Box>
        </Box>
      </Alert>
      <DeclineConfirm anchor={asking} name={first.name} onCancel={() => setAsking(null)} onConfirm={() => void run('decline')} />
      {dialog}
    </>
  );
}

/** Accept and decline as icon buttons, for a row in a table. */
export function AnswerButtons({ i }: { i: Invitation }) {
  const [asking, setAsking] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const late = expired(i);
  const run = async (verb: 'accept' | 'decline') => { setAsking(null); setBusy(true); await answer(i, verb); setBusy(false); };
  return (
    <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end', width: '100%' }}>
      <Tooltip title={late ? 'Expired' : 'Accept'} arrow>
        <span><IconButton size="small" aria-label={`Accept the invitation to ${i.name}`} disabled={late || busy} onClick={() => void run('accept')}><Check size={16} /></IconButton></span>
      </Tooltip>
      <Tooltip title="Decline" arrow>
        <span><IconButton size="small" aria-label={`Decline the invitation to ${i.name}`} aria-haspopup="dialog" disabled={busy} onClick={(e) => setAsking(e.currentTarget)}><X size={16} /></IconButton></span>
      </Tooltip>
      <DeclineConfirm anchor={asking} name={i.name} onCancel={() => setAsking(null)} onConfirm={() => void run('decline')} />
    </Box>
  );
}
