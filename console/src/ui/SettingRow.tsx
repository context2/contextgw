// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The one settings row: the label block on the left, the control in a fixed column at the right, an optional chip after it,
// a hairline between rows. Used by every settings page; a row narrower than 680px stacks.
import { type ReactNode, useId } from 'react';
import { Badge, Tooltip } from './kit';

/** A run of rows with a hairline between them, under an optional small heading. */
export function SettingGroup({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      {title && <h3 className="m-0 pb-1 pt-2 text-sm font-semibold text-kumo-subtle">{title}</h3>}
      <div className="[&>.setting-row+.setting-row]:border-t [&>.setting-row+.setting-row]:border-kumo-hairline">{children}</div>
    </div>
  );
}

/**
 * One setting: title and a one line description on the left (up to 520px), the control right aligned in a 200 to 280px
 * column, and `meta` (a chip) after it. `stacked` puts a wide control, such as a card grid, under the label at full width.
 * `metaWidth` keeps the controls of a group in one line when their chips differ in width.
 */
export function SettingRow({ title, description, children, meta, htmlFor, required, stacked, metaWidth, controlWidth = 'minmax(200px, 280px)' }: {
  title: ReactNode; description?: ReactNode; children?: ReactNode; meta?: ReactNode; htmlFor?: string; required?: boolean; stacked?: boolean;
  metaWidth?: number; controlWidth?: string;
}) {
  const id = useId();
  const Label = htmlFor ? 'label' : 'div';
  const label = (
    <div className="min-w-0 max-w-130">
      <Label id={id} {...(htmlFor ? { htmlFor } : {})} className="block text-[0.9375rem] font-medium leading-snug text-kumo-default">
        {title}{required && <span aria-hidden="true" className="ml-1 text-kumo-danger">*</span>}
      </Label>
      {description && <p className="m-0 mt-0.5 text-[0.8125rem] leading-snug text-kumo-subtle">{description}</p>}
    </div>
  );
  if (stacked) {
    return (
      <div className="setting-row flex min-w-0 flex-col gap-3 py-5" role="group" aria-labelledby={id}>
        {label}
        <div className="min-w-0">{children}</div>
      </div>
    );
  }
  const trailing = meta !== undefined || metaWidth !== undefined;
  return (
    <div className="setting-row min-w-0 @container">
      <div role="group" aria-labelledby={id} className="grid min-h-19 min-w-0 items-center gap-x-6 gap-y-2 py-5 max-[680px]:grid-cols-1"
        style={{ gridTemplateColumns: `minmax(0, 1fr) ${controlWidth}${trailing ? ` ${metaWidth ? `${metaWidth}px` : 'auto'}` : ''}` }}>
        {label}
        <div className="flex min-w-0 justify-end [&>*]:w-full [&>.setting-inline]:w-auto">{children}</div>
        {trailing && <div className="flex min-w-0 flex-wrap items-center justify-start gap-1.5">{meta}</div>}
      </div>
    </div>
  );
}

/** A control that keeps its own width in the control column, such as a button or a switch; it sits at the right edge. */
export function Inline({ children }: { children: ReactNode }) {
  return <div className="setting-inline inline-flex flex-wrap items-center justify-end gap-2">{children}</div>;
}

/** A small neutral outlined chip for a row's trailing column, with a tooltip saying what it means. */
export function MetaChip({ label, tip }: { label: ReactNode; tip?: string }) {
  const chip = <Badge variant="outline" tabIndex={tip ? 0 : undefined}>{label}</Badge>;
  return tip ? <Tooltip label={tip}>{chip}</Tooltip> : chip;
}
