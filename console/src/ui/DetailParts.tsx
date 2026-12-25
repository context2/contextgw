// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Pieces the space, skill, agent and trace pages share: the Details list, form rows, header save actions, an overflow menu.
import { Chip as MuiChip } from '@wso2/oxygen-ui';
import type { ReactNode } from 'react';
import { MoreHorizontal } from '../icons';
import { ActionIcon, DirtyActions, Menu, Tooltip } from './kit';
import { SettingGroup, SettingRow } from './SettingRow';
import { Section } from '../ui';

export type DetailRow = [label: string, value: ReactNode];

/** A detail page's figures and facts as one definition list in a card: label left, value right, a hairline between. */
export function DetailsCard({ title = 'Details', rows, children, columns, actions }: {
  title?: string; rows: (DetailRow | null | false | undefined)[]; children?: ReactNode;
  /** Lays the rows out side by side in columns on wide screens, for a card that spans the page. */
  columns?: boolean; actions?: ReactNode;
}) {
  const shown = rows.filter(Boolean) as DetailRow[];
  return (
    <Section title={title} actions={actions}>
      <dl className={columns ? 'details-list cols' : 'details-list'}>
        {shown.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {children}
    </Section>
  );
}

/** A small text chip for a version, a state or a grant; never coloured. */
export function TextChip({ children, mono }: { children: ReactNode; mono?: boolean }) {
  return <MuiChip size="small" label={children} className={mono ? 'text-chip mono' : 'text-chip'} sx={{ height: 22, fontWeight: 500, fontSize: '0.75rem' }} />;
}

export function Chips({ values, mono }: { values: ReactNode[]; mono?: boolean }) {
  return <span className="chip-list">{values.map((v, i) => <TextChip key={i} mono={mono}>{v}</TextChip>)}</span>;
}

/** A settings row: the shared SettingRow under the names these pages use. */
export function FormRow({ label, description, children, meta }: { label: ReactNode; description?: ReactNode; children?: ReactNode; meta?: ReactNode }) {
  return <SettingRow title={label} description={description} meta={meta}>{children}</SettingRow>;
}

/** A group of rows under a 12px uppercase heading: the shared SettingGroup. */
export function RowGroup({ title, children }: { title: string; children: ReactNode }) {
  return <SettingGroup title={title}>{children}</SettingGroup>;
}

/** A form's Save and Discard for the page header: the shared DirtyActions. */
export function SaveActions(props: {
  dirty: boolean; saving?: boolean; onSave: () => void; onDiscard: () => void; saveLabel?: string; discardLabel?: string; create?: boolean;
}) {
  return <DirtyActions {...props} />;
}

interface OverflowAction { key: string; label: string; icon?: ReactNode; danger?: boolean; onClick: () => void }

/** The less used actions of a page behind one icon button. */
export function OverflowMenu({ label = 'More actions', actions }: { label?: string; actions: OverflowAction[] }) {
  if (!actions.length) return null;
  return (
    <Menu position="bottom-end" width={200}>
      <Menu.Target>
        <Tooltip label={label}>
          <ActionIcon aria-label={label} className="overflow-button"><MoreHorizontal size={18} /></ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        {actions.map((a) => (
          <Menu.Item key={a.key} leftSection={a.icon} color={a.danger ? 'red' : undefined} onClick={a.onClick}>{a.label}</Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
