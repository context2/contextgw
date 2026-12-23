// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The organization in the top bar: the one you work inside, the ones you may switch to, and which is the default.
import { Badge, Group, Menu, UnstyledButton } from '@mantine/core';
import { api, chosenOrg, session, useApi } from '../api';
import { CheckBold, ChevronDown } from '../icons';
import { notify } from '../ui';
import { type Orgs, ORGS_PATH, treeOf } from './OrgDialog';

export function OrgSwitcher() {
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
