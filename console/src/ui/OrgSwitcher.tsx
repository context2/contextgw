// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The organization in the top bar: the one you work inside, the ones you may switch to, and which is the default.
import { Badge, Group, Menu, UnstyledButton } from '@mantine/core';
import { api, chosenOrg, session, switchTo, useApi } from '../api';
import { CheckBold, ChevronDown } from '../icons';
import { notify } from '../ui';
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
  if (held.length < 2) return null;
  return (
    <Menu position="bottom-end" width={280} withinPortal>
      <Menu.Target>
        <UnstyledButton className="org-switch" aria-label={`Organization: ${current.name}`}>
          <span className="org-switch-label">Organization</span>
          <span className="org-switch-value">{current.name}<ChevronDown size={14} aria-hidden="true" /></span>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {held.map((m) => (
          <Menu.Item key={m.org_id} onClick={() => m.org_id !== current.org_id && switchTo(m.org_id, m.name)}
            rightSection={m.org_id === current.org_id ? <CheckBold size={12} /> : undefined}>
            <Group gap={8} wrap="nowrap">
              {m.name}<Badge variant="light" color={m.relation === 'owner' ? 'gray' : 'teal'} size="xs">{m.relation === 'owner' ? 'Owner' : 'Member'}</Badge>
              {m.plan && <Badge variant="outline" color="gray" size="xs" aria-label={`Plan ${m.plan}`}>{m.plan}</Badge>}
            </Group>
          </Menu.Item>
        ))}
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
      <Menu.Dropdown>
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
