// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// One row of the Marketplace, the same for a plugin and for a module: its icon, name, what it does, its state and its buttons.
import { Badge, Text, UnstyledButton } from '@mantine/core';
import type { ReactNode } from 'react';

export function MarketRow(props: {
  icon: ReactNode; title: string; id?: string; badge?: string; description?: string; status: ReactNode; note?: ReactNode; chips?: ReactNode;
  actions?: ReactNode; onOpen?: () => void;
}) {
  const title = <span className="mrow-name">{props.title}</span>;
  return (
    <article className="mrow">
      <span className="mrow-icon">{props.icon}</span>
      <div className="mrow-main">
        <div className="mrow-title">
          {props.onOpen ? <UnstyledButton className="mrow-link" onClick={props.onOpen}>{title}</UnstyledButton> : title}
          {props.id && <Text component="span" size="xs" c="dimmed" className="mono">{props.id}</Text>}
          {props.badge && <Badge color="gray" variant="light" size="sm" className="mrow-badge">{props.badge}</Badge>}
        </div>
        {props.description && <Text size="sm" c="dimmed" lineClamp={2}>{props.description}</Text>}
        {props.chips}
        {props.note}
      </div>
      <div className="mrow-status">{props.status}</div>
      <div className="mrow-actions">{props.actions}</div>
    </article>
  );
}
