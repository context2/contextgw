// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Settings rows: label and line on the left, the control on the right; with choice cards, a disclosure,
// a details list, the discard dialog and an autosave status, for the connect, limits, account, organization, group and user pages.
import { Collapsible } from '@cloudflare/kumo';
import { type ReactNode, useEffect, useState } from 'react';
import { Check, ChevronDown } from '../icons';
import { Button, Modal } from './kit';
import { SettingGroup, SettingRow } from './SettingRow';

export { Inline } from './SettingRow';

/** A group of rows with hairlines between them; see SettingRow. */
export function Rows({ children }: { children: ReactNode }) {
  return <SettingGroup>{children}</SettingGroup>;
}

/** One setting, drawn by the shared SettingRow: label and line on the left, the control right; `stacked` for wide controls. */
export function Row({ label, description, htmlFor, required, children, stacked, meta }: {
  label: ReactNode; description?: ReactNode; htmlFor?: string; required?: boolean; children: ReactNode; stacked?: boolean; meta?: ReactNode;
}) {
  return <SettingRow title={label} description={description} htmlFor={htmlFor} required={required} stacked={stacked} meta={meta}>{children}</SettingRow>;
}

/** Keeps a field's own label for screen readers only, where the row already shows it. */
export function Bare({ children }: { children: ReactNode }) {
  return <div className="min-w-0 [&_label]:sr-only">{children}</div>;
}

/** A choice card: radio or checkbox or icon top left, the title and a line, and when chosen a 2px brand edge and a check top right. */
export function ToggleCard({ title, text, icon, checked, onChange, disabled, type = 'radio', name, value, children, label }: {
  title: ReactNode; text?: ReactNode; icon?: ReactNode; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean;
  type?: 'radio' | 'checkbox'; name?: string; value?: string; children?: ReactNode; label?: string;
}) {
  return (
    <label data-on={checked || undefined}
      className={`relative flex min-w-0 items-start gap-3 rounded-xl border-2 p-4 pr-12 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-kumo-brand ${
        disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'} ${checked ? 'border-kumo-brand bg-kumo-tint' : 'border-kumo-hairline bg-kumo-base hover:border-kumo-line'}`}>
      <input type={type} className={icon ? 'sr-only' : 'mt-0.5 size-4 flex-none accent-[var(--color-kumo-brand)]'} checked={checked} disabled={disabled} name={name} value={value}
        aria-label={label} onChange={(e) => onChange(type === 'radio' ? true : e.target.checked)} />
      {icon && <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-lg bg-kumo-fill text-kumo-default [&_svg]:size-5">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-kumo-default">{title}</span>
        {text && <span className="mt-0.5 block text-[0.8125rem] leading-snug text-kumo-subtle">{text}</span>}
        {children}
      </span>
      {checked && <span aria-hidden="true" className="absolute right-3.5 top-3.5 grid size-5 place-items-center rounded-full bg-kumo-brand text-white"><Check size={12} /></span>}
    </label>
  );
}

const GRID_COLS = { 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3' } as const;
/** Cards side by side: two columns, one on a phone; `cols` 3 for the client picker. */
export function CardGrid({ children, cols = 2, label, role = 'radiogroup' }: { children: ReactNode; cols?: 2 | 3; label: string; role?: string }) {
  return <div role={role} aria-label={label} className={`grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 ${GRID_COLS[cols]}`}>{children}</div>;
}

/** A disclosure with a chevron, such as More options; closed until opened. */
export function Disclosure({ title, description, children, defaultOpen = false }: {
  title: ReactNode; description?: ReactNode; children: ReactNode; defaultOpen?: boolean;
}) {
  return (
    <Collapsible.Root defaultOpen={defaultOpen} className="overflow-hidden rounded-xl border border-kumo-hairline">
      <Collapsible.Trigger className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-5 py-3 text-left hover:bg-kumo-tint">
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-semibold text-kumo-default">{title}</span>
          {description && <span className="text-[0.8125rem] text-kumo-subtle">{description}</span>}
        </span>
        <ChevronDown size={18} />
      </Collapsible.Trigger>
      <Collapsible.Panel><div className="border-t border-kumo-hairline px-5 pb-6 pt-5">{children}</div></Collapsible.Panel>
    </Collapsible.Root>
  );
}

/** Figures and facts as rows: the label on the left, the value on the right; stacked on a phone. */
export function DetailsList({ items, label }: { items: [ReactNode, ReactNode][]; label?: string }) {
  return (
    <dl aria-label={label} className="-my-3 grid min-w-0 gap-x-10">
      {items.map(([k, v], i) => (
        <div key={i} className="grid items-center gap-x-6 gap-y-0.5 border-t border-kumo-hairline py-3 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_auto]">
          <dt className="m-0 text-sm text-kumo-subtle">{k}</dt>
          <dd className="m-0 min-w-0 text-sm tabular-nums text-kumo-default [overflow-wrap:anywhere] sm:text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Asks before discarding: stay, or leave and lose the changes. */
export function DiscardDialog({ open, onClose, onConfirm, title = 'Discard Unsaved Changes?', description = 'Your changes will be lost if you leave.',
  confirm = 'Discard Changes', stay = 'Keep Editing' }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title?: string; description?: string; confirm?: string; stay?: string;
}) {
  return (
    <Modal opened={open} onClose={onClose} title={title} size="xs">
      <p className="m-0 text-sm text-kumo-subtle">{description}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="default" onClick={onClose}>{stay}</Button>
        <Button color="red" onClick={onConfirm}>{confirm}</Button>
      </div>
    </Modal>
  );
}

/** A plain browser warning when the tab closes or reloads with unsaved changes; no popup inside the page. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}

/** Saving, then Saved with a check that fades after two seconds; for the header of a card that saves by itself. */
export function AutosaveStatus({ saving, savedAt, error }: { saving: boolean; savedAt: number; error?: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!savedAt) return;
    setShown(true);
    const t = window.setTimeout(() => setShown(false), 2000);
    return () => window.clearTimeout(t);
  }, [savedAt]);
  const text = saving ? 'Saving...' : error ? 'Not saved' : shown ? 'Saved' : '';
  return (
    <span role="status" aria-live="polite" className={`min-h-9 items-center gap-1.5 text-[0.8125rem] transition-opacity ${text ? 'inline-flex opacity-100' : 'hidden opacity-0'} ${error && !saving ? 'text-kumo-danger' : 'text-kumo-subtle'}`}>
      {!saving && !error && shown && <Check size={14} />}{text}
    </span>
  );
}
