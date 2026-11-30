// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Dropdown, Menu } from '@arco-design/web-react';
import type { ReactNode } from 'react';
import { Ellipsis } from '../icons';

export interface RowAction { key: string; label: string; icon?: ReactNode; danger?: boolean; disabled?: boolean; onClick: () => void }

export function RowMenu({ actions, label }: { actions: RowAction[]; label: string }) {
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Dropdown trigger="click" position="br" droplist={
        <Menu onClickMenuItem={(key) => actions.find((a) => a.key === key)?.onClick()}>
          {actions.map((a) => (
            <Menu.Item key={a.key} disabled={a.disabled} style={a.danger ? { color: 'rgb(var(--cx-danger))' } : undefined}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>{a.icon}{a.label}</span>
            </Menu.Item>
          ))}
        </Menu>
      }>
        <Button type="text" size="small" shape="circle" aria-label={`Actions for ${label}`} icon={<Ellipsis size={18} />} />
      </Dropdown>
    </span>
  );
}
