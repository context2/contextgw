// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The organization in the top bar: the one you work inside, the ones you may switch to, and which is the default.
import { Badge, Group, Menu, Tooltip, UnstyledButton } from '@mantine/core';
import { useEffect, useState } from 'react';
import { api, chosenOrg, makeDefault, session, switchTo, useApi } from '../api';
import { CheckBold, ChevronDown, Star, StarFilled } from '../icons';
import { notify } from '../ui';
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
  const [chosen, setChosen] = useState(session.claims().default_org);  // follows the star at once
  useEffect(() => { const on = () => setChosen(session.claims().default_org); window.addEventListener('contextgw:default', on); return () => window.removeEventListener('contextgw:default', on); }, []);
  if (held.length < 2) return null;
  return (
    <Menu position="bottom-end" width={300} withinPortal>
      <Menu.Target>
        <UnstyledButton className="org-switch" aria-label={`Organization: ${current.name}`}>
          <span className="org-switch-label">Organization</span>
          <span className="org-switch-value">{current.name}<ChevronDown size={14} aria-hidden="true" /></span>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown ref={quiet}>
        {held.map((m) => {
          const on = m.org_id === current.org_id;
          const starred = chosen === m.org_id;
          return (
            <div key={m.org_id} className="org-line" role="none">
              <Menu.Item className="org-row" data-selected={on || undefined} onClick={() => !on && switchTo(m.org_id, m.name)}
                leftSection={<span className="org-check">{on && <CheckBold size={12} />}</span>}
                rightSection={m.plan ? <PlanBadge name={m.plan} className="org-plan" /> : undefined}>
                <span className="org-name" title={m.name}>{m.name}</span>
                <span className="org-role">{m.relation === 'owner' ? 'Owner' : 'Member'}</span>
              </Menu.Item>
              <Tooltip label={starred ? 'Opens at sign-in' : 'Open this at sign-in'} position="left">
                <Menu.Item className="org-star" closeMenuOnClick={false} disabled={starred} aria-label={starred ? `${m.name} is the default organization` : `Make ${m.name} the default organization`}
                  onClick={() => void makeDefault(m.org_id, m.name)}>
                  {starred ? <StarFilled size={16} /> : <Star size={16} />}
                </Menu.Item>
              </Tooltip>
            </div>
          );
        })}
      </Menu.Dropdown>
    </Menu>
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
    <Menu position="bottom-end" width={260} withinPortal>
      <Menu.Target>
        <UnstyledButton className="org-switch" aria-label={`Organization: ${current.name}`}>
          <span className="org-switch-label">Organization</span>
          <span className="org-switch-value">{current.name}<ChevronDown size={14} aria-hidden="true" /></span>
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
