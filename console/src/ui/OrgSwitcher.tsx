// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The organization in the top bar: the one you work inside, the top-level ones to switch to, and which is the default.
import { Badge, Group, Menu, UnstyledButton } from '@mantine/core';
import { api, chosenOrg, session, useApi } from '../api';
import { CheckBold, ChevronDown } from '../icons';
import { notify } from '../ui';

interface Org { org_id: string; name: string }
interface Orgs { orgs: Org[]; current: string; default: string; platform: boolean; managed: boolean }

export function OrgSwitcher() {
  const view = useApi<Orgs>(session.can('tokens:manage') ? '/admin/console/orgs' : null);
  const data = view.data;
  if (!data || data.orgs.length < 2) return null;
  const current = data.orgs.find((o) => o.org_id === data.current) ?? data.orgs[0];
  const pick = (id: string) => { chosenOrg.set(id === data.default ? null : id); window.location.reload(); };
  const makeDefault = async () => {
    if (await notify(api('/admin/console/orgs/default', 'PUT', { org_id: current.org_id }), `${current.name} is the default`)) { chosenOrg.set(null); view.reload(); }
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
        {data.orgs.map((o) => (
          <Menu.Item key={o.org_id} disabled={!data.platform && o.org_id !== current.org_id} onClick={() => pick(o.org_id)}
            rightSection={o.org_id === current.org_id ? <CheckBold size={12} /> : undefined}>
            <Group gap={8} wrap="nowrap">{o.name}{o.org_id === data.default && <Badge variant="light" color="gray" size="xs">Default</Badge>}</Group>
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
