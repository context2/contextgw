// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The organization in the top bar: the one you work inside, the ones you may switch to, and which is the default.
import { ActionIcon, Anchor, Badge, ButtonBase, Group, Menu, Popover, Tooltip, UnstyledButton } from './kit';
import { type KeyboardEvent, useContext, useEffect, useState } from 'react';
import { Navigation, parsePath, routeHref } from './context';
import { api, chosenOrg, makeDefault, session, switchTo, useApi } from '../api';
import { CheckBold, ChevronDown, Star, StarFilled } from '../icons';
import { notify } from '../ui';
import { NameAvatar } from './NameAvatar';
import { PlanBadge } from './PlanBadge';
import { type Orgs, ORGS_PATH, treeOf } from './OrgDialog';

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
  const [open, setOpen] = useState(false);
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
    <Popover opened={open} onChange={setOpen} width={360} position="bottom-start" offset={8}>
      <Popover.Target>
        <UnstyledButton className="org-switch" aria-label={`Organization ${current.name}`} aria-haspopup="dialog" aria-expanded={open}>
          <NameAvatar name={current.org_id} kind="org" size={24} />
          <span className="org-switch-text">
            <span className="org-switch-label">Organization</span>{' '}
            <span className="org-switch-value">{current.name}<ChevronDown size={14} aria-hidden="true" /></span>
          </span>
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown role="dialog" aria-label="Organizations" p="xs">
        <div role="presentation" className="flex max-h-[min(480px,calc(100vh-96px))] flex-col" onKeyDown={onKey}>
          <ul className="m-0 flex-1 list-none overflow-y-auto p-0">
            {held.map((m) => {
              const on = m.org_id === current.org_id;
              const starred = chosen === m.org_id;
              return (
                <li key={m.org_id} className={`grid grid-cols-[minmax(0,1fr)_40px] items-center gap-1 rounded-lg hover:bg-kumo-tint ${on ? 'bg-kumo-tint' : ''}`}>
                  <ButtonBase data-org-row aria-current={on || undefined} onClick={() => { if (!on) void switchTo(m.org_id); else setOpen(false); }}
                    className="grid min-h-14 grid-cols-[20px_32px_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-kumo-brand">
                    <span aria-hidden="true" className="grid place-items-center text-kumo-brand">{on && <CheckBold size={14} />}</span>
                    <NameAvatar name={m.org_id} kind="org" size={32} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-[15px] font-medium leading-tight text-kumo-default">{m.name}</span>
                      <span className="text-xs leading-tight text-kumo-subtle">{m.relation === 'owner' ? 'Owner' : 'Member'}</span>
                    </span>
                    <span className="justify-self-end">{m.plan && <PlanBadge name={m.plan} />}</span>
                  </ButtonBase>
                  <Tooltip label={starred ? 'Opens at sign-in' : 'Open this at sign-in'} position="left">
                    <ActionIcon disabled={starred} aria-label={starred ? `${m.name} is the default organization` : `Make ${m.name} the default organization`}
                      onClick={() => void makeDefault(m.org_id, m.name)} className={starred ? 'text-kumo-brand' : undefined}>
                      {starred ? <StarFilled size={16} /> : <Star size={16} />}
                    </ActionIcon>
                  </Tooltip>
                </li>
              );
            })}
          </ul>
          {session.can('tokens:manage') && (
            <div className="mt-2 border-t border-kumo-hairline pt-2">
              <Anchor component="button" className="px-3 py-1 text-sm font-medium" onClick={() => { setOpen(false); go('orgs'); }}>Organizations</Anchor>
            </div>
          )}
        </div>
      </Popover.Dropdown>
    </Popover>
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
  const pick = (id: string) => { chosenOrg.set(id === home ? null : id); window.location.assign(routeHref(parsePath().page)); };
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
      <Menu.Dropdown>
        {listed.map((o) => (
          <Menu.Item key={o.org_id} disabled={!switchable && o.org_id !== current.org_id} onClick={() => pick(o.org_id)}
            rightSection={o.org_id === current.org_id ? <CheckBold size={12} /> : undefined}>
            <Group gap={8} wrap="nowrap" style={{ paddingLeft: (o.depth ?? 0) * 12 }}>
              {o.name}{data.platform && o.org_id === data.default && <Badge variant="outline">Default</Badge>}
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
