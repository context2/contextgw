// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The organization in the top bar: the one you work inside, the ones you may switch to, and which is the default.
import { Badge, Group, Menu, UnstyledButton } from './kit';
import { Box, ButtonBase, Divider, IconButton, Link, Popover, Tooltip as MuiTooltip, Typography } from '@wso2/oxygen-ui';
import { type KeyboardEvent, type MouseEvent, useContext, useEffect, useState } from 'react';
import { Navigation } from './context';
import { api, chosenOrg, makeDefault, session, switchTo, useApi } from '../api';
import { CheckBold, ChevronDown, Star, StarFilled } from '../icons';
import { notify } from '../ui';
import { NameAvatar } from './NameAvatar';
import { PlanBadge } from './PlanBadge';
import { type Orgs, ORGS_PATH, treeOf } from './OrgDialog';

// The menu's focus helper is an empty element with a tabindex inside the list; screen readers need not see it
const quiet = (el: HTMLDivElement | null) => el?.querySelector('[data-autofocus]')?.setAttribute('aria-hidden', 'true');

export function OrgSwitcher() {
  if (session.tenant()?.needs_org) return null;  // no organization yet: nothing to show or switch
  const held = session.memberships();
  if (held.length > 0) return <Memberships />;
  return <AdminSwitcher />;
}

// A person's organizations: their own tenant's and the ones they joined; choosing one reissues the session there
function Memberships() {
  const held = session.memberships();
  const current = held.find((m) => m.org_id === session.claims().org) ?? held[0];
  const go = useContext(Navigation);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [chosen, setChosen] = useState(session.claims().default_org);  // follows the star at once
  useEffect(() => { const on = () => setChosen(session.claims().default_org); window.addEventListener('contextgw:default', on); return () => window.removeEventListener('contextgw:default', on); }, []);
  if (held.length < 2) return null;
  // Up and down move between the organizations, as in a menu
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-org-row]')];
    if (!rows.length) return;
    e.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows[(at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length + (at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % rows.length].focus();
  };
  return (
    <>
      <UnstyledButton className="org-switch" aria-label={`Organization ${current.name}`} aria-haspopup="dialog" aria-expanded={!!anchor}
        onClick={(e: MouseEvent<HTMLElement>) => setAnchor(anchor ? null : e.currentTarget)}>
        <NameAvatar name={current.org_id} kind="org" size={24} />
        <span className="org-switch-text">
          <span className="org-switch-label">Organization</span>{' '}
          <span className="org-switch-value">{current.name}<ChevronDown size={14} aria-hidden="true" /></span>
        </span>
      </UnstyledButton>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} marginThreshold={12}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Organizations', onKeyDown: onKey, sx: {
          mt: 1, width: 360, maxWidth: 'calc(100vw - 24px)', borderRadius: '12px', p: 1, bgcolor: 'var(--surface-card-raised)', backgroundImage: 'none', backdropFilter: 'none',
          border: 1, borderColor: 'divider', boxShadow: '0 16px 40px rgb(0 0 0 / 16%)', display: 'flex', flexDirection: 'column', maxHeight: 'min(480px, calc(100vh - 96px))',
        } } as never }}>
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', overflowY: 'auto', flex: 1 }}>
          {held.map((m) => {
            const on = m.org_id === current.org_id;
            const starred = chosen === m.org_id;
            return (
              <Box component="li" key={m.org_id} sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 40px', alignItems: 'center', gap: 0.5, borderRadius: '8px',
                bgcolor: on ? 'var(--surface-row-hover)' : undefined, '&:hover': { bgcolor: 'var(--surface-row-hover)' } }}>
                <ButtonBase data-org-row aria-current={on || undefined} onClick={() => { if (!on) void switchTo(m.org_id, m.name); else setAnchor(null); }}
                  sx={{ display: 'grid', gridTemplateColumns: '20px 32px minmax(0, 1fr) auto', alignItems: 'center', columnGap: 1.5, minHeight: 56, px: 1.25, textAlign: 'left',
                    borderRadius: '8px', '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
                  <Box component="span" aria-hidden="true" sx={{ display: 'grid', placeItems: 'center', color: 'primary.main' }}>{on && <CheckBold size={14} />}</Box>
                  <NameAvatar name={m.org_id} kind="org" size={32} />
                  <Box component="span" sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <Typography component="span" sx={{ fontSize: 15, fontWeight: 500, lineHeight: 1.3, color: 'text.primary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</Typography>
                    <Typography component="span" sx={{ fontSize: 12, lineHeight: 1.3, color: 'text.secondary' }}>{m.relation === 'owner' ? 'Owner' : 'Member'}</Typography>
                  </Box>
                  <Box component="span" sx={{ justifySelf: 'end' }}>{m.plan && <PlanBadge name={m.plan} />}</Box>
                </ButtonBase>
                <MuiTooltip title={starred ? 'Opens at sign-in' : 'Open this at sign-in'} placement="left" arrow>
                  <span>
                    <IconButton disabled={starred} aria-label={starred ? `${m.name} is the default organization` : `Make ${m.name} the default organization`}
                      onClick={() => void makeDefault(m.org_id, m.name)}
                      sx={{ width: 40, height: 40, color: 'text.secondary', '&.Mui-disabled': { color: 'primary.main' } }}>
                      {starred ? <StarFilled size={16} /> : <Star size={16} />}
                    </IconButton>
                  </span>
                </MuiTooltip>
              </Box>
            );
          })}
        </Box>
        {session.can('tokens:manage') && (
          <>
            <Divider sx={{ my: 1 }} />
            <Link component="button" type="button" underline="hover" onClick={() => { setAnchor(null); go('orgs'); }}
              sx={{ alignSelf: 'flex-start', px: 1.25, py: 0.75, fontSize: '0.875rem', fontWeight: 500 }}>Organizations</Link>
          </>
        )}
      </Popover>
    </>
  );
}

function AdminSwitcher() {
  const view = useApi<Orgs>(session.can('tokens:manage') ? ORGS_PATH : null);
  const data = view.data;
  const tenant = session.tenant();
  const switchable = !!data && (data.platform || data.managed || !!tenant);
  const listed = data ? (!data.platform && switchable ? treeOf(data) : data.orgs) : [];  // a tenant's admin: any of its own
  if (!data || listed.length < 2) return null;
  const current = listed.find((o) => o.org_id === data.current) ?? listed[0];
  const home = session.claims().org ?? data.default;  // where a session works when it names none
  const pick = (id: string) => { chosenOrg.set(id === home ? null : id); window.location.reload(); };
  const makeDefault = async () => {
    if (await notify(api(`${ORGS_PATH}/default`, 'PUT', { org_id: current.org_id }), `${current.name} is the default`)) { chosenOrg.set(null); view.reload(); }
  };
  return (
    <Menu position="bottom-end" width={260}>
      <Menu.Target>
        <UnstyledButton className="org-switch" aria-label={`Organization ${current.name}`}>
          <NameAvatar name={current.org_id} kind="org" size={24} />
          <span className="org-switch-text">
            <span className="org-switch-label">Organization</span>{' '}
            <span className="org-switch-value">{current.name}<ChevronDown size={14} aria-hidden="true" /></span>
          </span>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown ref={quiet}>
        {listed.map((o) => (
          <Menu.Item key={o.org_id} disabled={!switchable && o.org_id !== current.org_id} onClick={() => pick(o.org_id)}
            rightSection={o.org_id === current.org_id ? <CheckBold size={12} /> : undefined}>
            <Group gap={8} wrap="nowrap" style={{ paddingLeft: (o.depth ?? 0) * 12 }}>
              {o.name}{data.platform && o.org_id === data.default && <Badge variant="light" color="gray" size="xs">Default</Badge>}
            </Group>
          </Menu.Item>
        ))}
        {data.platform && (
          <>
            <Menu.Divider />
            <Menu.Item disabled={current.org_id === data.default} onClick={makeDefault}>Make {current.name} the default</Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
