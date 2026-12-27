// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The console's building blocks on Kumo: the names and props the pages were written against, drawn with Kumo's components and
// semantic tokens, so every page takes Kumo's look without a rewrite of its logic.
// oxlint-disable typescript/no-explicit-any -- each block takes the open set of props its callers pass
import {
  Badge as KumoBadge, Banner, Button as KumoButton, Checkbox as KumoCheckbox, Collapsible as KumoCollapsible, Combobox, Dialog as KumoDialog,
  DropdownMenu, Input, InputArea, InputGroup, Surface, Link as KumoLink, LinkButton as KumoLinkButton, Loader as KumoLoader,
  Popover as KumoPopover, Select as KumoSelect, SensitiveInput, Switch as KumoSwitch, TagInput, Tabs as KumoTabs, Tooltip as KumoTooltip,
} from '@cloudflare/kumo';
import {
  type CSSProperties, type ReactNode, createContext, isValidElement, useContext, useEffect, useId, useState,
} from 'react';
import { ChevronDown, X } from '../icons';

type Fn = (...args: any[]) => any;
// Open props, with the callbacks typed so a caller's handler gets its arguments
interface P {
  [key: string]: any;
  onChange?: Fn; onClick?: Fn; onClose?: Fn; onKeyDown?: Fn; renderOption?: Fn; filter?: Fn; onOpen?: Fn; onBlur?: Fn; onFocus?: Fn;
  onSearchChange?: Fn; onDropdownOpen?: Fn; onOptionSubmit?: Fn; onMouseEnter?: Fn; onMouseLeave?: Fn;
}

// Spacing and type sizes, the scale the pages were written in
const SPACE: Record<string, number> = { xs: 10, sm: 12, md: 16, lg: 20, xl: 32 };
const px = (v: unknown) => (typeof v === 'number' ? `${v}px` : typeof v === 'string' && v in SPACE ? `${SPACE[v]}px` : (v as string | undefined));
const length = (v: unknown) => (typeof v === 'number' ? `${v}px` : (v as string | undefined));
const COLOR: Record<string, string> = {
  dimmed: 'var(--text-color-kumo-subtle)', gray: 'var(--text-color-kumo-subtle)', red: 'var(--text-color-kumo-danger)',
  green: 'var(--text-color-kumo-success)', teal: 'var(--text-color-kumo-success)', yellow: 'var(--text-color-kumo-warning)',
  orange: 'var(--text-color-kumo-warning)', blue: 'var(--text-color-kumo-link)', indigo: 'var(--text-color-kumo-link)',
  white: '#fff', black: 'var(--text-color-kumo-default)',
};
const color = (v: unknown) => (typeof v === 'string' ? COLOR[v] ?? v : undefined);
const SPACING: Record<string, string[]> = {
  m: ['margin'], mt: ['marginTop'], mb: ['marginBottom'], ml: ['marginLeft'], mr: ['marginRight'], mx: ['marginLeft', 'marginRight'],
  my: ['marginTop', 'marginBottom'], p: ['padding'], pt: ['paddingTop'], pb: ['paddingBottom'], pl: ['paddingLeft'], pr: ['paddingRight'],
  px: ['paddingLeft', 'paddingRight'], py: ['paddingTop', 'paddingBottom'],
};
const SIZES: Record<string, string> = { w: 'width', h: 'height', maw: 'maxWidth', mah: 'maxHeight', miw: 'minWidth', mih: 'minHeight' };

/** Splits the style shorthands (mt, c, fw, w and the like) off a block's props into a `style`, leaving the rest to pass on. */
function split(props: P): [CSSProperties, P] {
  const style: Record<string, unknown> = {};
  const rest: P = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k in SPACING) for (const css of SPACING[k]) style[css] = px(v);
    else if (k in SIZES) style[SIZES[k]] = length(v);
    else if (k === 'c') style.color = color(v);
    else if (k === 'fz') style.fontSize = typeof v === 'string' && v in FONT ? FONT[v] : length(v);
    else if (k === 'fw') style.fontWeight = v;
    else if (k === 'ta') style.textAlign = v;
    else if (k === 'lh') style.lineHeight = v;
    else if (k === 'tt') style.textTransform = v;
    else if (k === 'lts') style.letterSpacing = v;
    else if (k === 'ff') style.fontFamily = v === 'monospace' ? 'var(--mono)' : v;
    else if (k === 'bg') style.background = color(v);
    else if (k === 'flex') style.flex = v;
    else if (k === 'display') style.display = v;
    else if (k === 'pos') style.position = v;
    else if (k === 'opacity') style.opacity = v;
    else if (k === 'sx') Object.assign(style, sxStyle(v));
    else rest[k] = v;
  }
  return [style as CSSProperties, rest];
}

// An `sx` object as the pages wrote it: spacing in 8px steps, theme colour names, a responsive value taken at its base; selectors do not carry over
const SX_COLOR: Record<string, string> = {
  'text.secondary': 'var(--text-color-kumo-subtle)', 'text.primary': 'var(--text-color-kumo-default)', 'text.disabled': 'var(--text-color-kumo-inactive)',
  'primary.main': 'var(--color-kumo-brand)', 'error.main': 'var(--text-color-kumo-danger)', 'success.main': 'var(--text-color-kumo-success)',
  'warning.main': 'var(--text-color-kumo-warning)', divider: 'var(--color-kumo-hairline)', 'common.white': '#fff', 'background.paper': 'var(--color-kumo-base)',
  'action.hover': 'var(--color-kumo-tint)', 'action.selected': 'var(--color-kumo-fill)', 'background.default': 'var(--color-kumo-canvas)',
};
const SX_SPACE: Record<string, string[]> = { ...SPACING, gap: ['gap'], rowGap: ['rowGap'], columnGap: ['columnGap'] };
const SX_COLOR_KEYS = ['color', 'borderColor', 'backgroundColor', 'background'];
function sxStyle(sx: unknown): CSSProperties {
  const out: Record<string, unknown> = {};
  if (!sx || typeof sx !== 'object') return out;
  for (const [k, raw] of Object.entries(sx as P)) {
    if (raw === undefined || raw === null || raw === false || k.startsWith('&') || k.startsWith('@') || k.startsWith(':')) continue;
    const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as P).xs ?? (raw as P).base ?? Object.values(raw as P)[0] : raw;
    if (k in SX_SPACE) for (const css of SX_SPACE[k]) out[css] = typeof v === 'number' ? `${v * 8}px` : v;
    else if (k === 'bgcolor') out.backgroundColor = typeof v === 'string' ? SX_COLOR[v] ?? v : v;
    else if (SX_COLOR_KEYS.includes(k)) out[k] = typeof v === 'string' ? SX_COLOR[v] ?? v : v;
    else if (k === 'border' || k === 'borderTop' || k === 'borderBottom' || k === 'borderLeft' || k === 'borderRight') out[k] = v === 1 ? '1px solid var(--color-kumo-hairline)' : v;
    else if (k === 'borderRadius') out[k] = typeof v === 'number' ? `${v * 4}px` : v;
    else if (k === 'fontSize' && typeof v === 'number') out[k] = `${v}px`;
    else out[k] = v;
  }
  return out as CSSProperties;
}
const FONT: Record<string, string> = { xs: '0.75rem', sm: '0.8125rem', md: '0.875rem', lg: '1rem', xl: '1.125rem' };
const joined = (...names: (string | undefined | false)[]) => names.filter(Boolean).join(' ') || undefined;

// Text
const TEXT_CLASS: Record<string, string> = { xs: 'text-xs', sm: 'text-sm', md: 'text-base', lg: 'text-lg', xl: 'text-xl' };
export function Text({ size: s = 'md', truncate, lineClamp, component = 'p', children, inherit, span, className, style: own, ...props }: P) {
  const [style, rest] = split(props);
  const Tag = span ? 'span' : component;
  const clamp: CSSProperties = lineClamp ? { display: '-webkit-box', WebkitLineClamp: lineClamp, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : {};
  const dim = props.c === 'dimmed' || props.c === 'gray';
  const base = inherit ? undefined : joined(TEXT_CLASS[s] ?? 'text-base', dim ? 'text-kumo-subtle' : 'text-kumo-default', 'leading-normal');
  return <Tag className={joined(base, truncate && 'truncate', className)} style={{ margin: 0, ...(inherit ? { fontSize: 'inherit' } : {}), ...style, ...clamp, ...own }} {...rest}>{children}</Tag>;
}

/** The id under a name, only when it adds something: an id that repeats the name is left out. */
export function SubId({ name, id }: { name?: string | null; id?: string | null }) {
  if (!id || (name ?? '').trim().toLowerCase() === id.trim().toLowerCase()) return null;
  return <Text size="xs" c="dimmed" className="mono" truncate title={id}>{id}</Text>;
}

export function Title({ order = 2, children, className, style: own, ...props }: P) {
  const [style, rest] = split(props);
  const Tag = `h${order}` as 'h2';
  return <Tag className={joined(order === 1 ? 'text-3xl font-semibold' : order === 2 ? 'text-2xl font-semibold' : 'text-lg font-semibold', 'text-kumo-strong', className)} style={{ margin: 0, ...style, ...own }} {...rest}>{children}</Tag>;
}

// Layout
const ALIGN: Record<string, string> = { center: 'center', 'flex-start': 'flex-start', 'flex-end': 'flex-end', baseline: 'baseline', stretch: 'stretch', start: 'flex-start', end: 'flex-end' };
export function Group({ gap = 'md', justify, align = 'center', wrap = 'wrap', grow, children, style: own, component, className, ...props }: P) {
  const [style, rest] = split(props);
  const Tag = component ?? 'div';
  return (
    <Tag className={joined('flex', grow && '*:flex-1', className)} style={{
      flexDirection: 'row', alignItems: ALIGN[align] ?? align, flexWrap: wrap, gap: px(gap), justifyContent: justify, ...style, ...own,
    }} {...rest}>{children}</Tag>
  );
}

export function Stack({ gap = 'md', align, justify, children, style: own, component, className, ...props }: P) {
  const [style, rest] = split(props);
  const Tag = component ?? 'div';
  return (
    <Tag className={joined('flex flex-col', className)} style={{ gap: px(gap), alignItems: align ? ALIGN[align] ?? align : 'stretch', justifyContent: justify, ...style, ...own }} {...rest}>
      {children}
    </Tag>
  );
}

const COLS: Record<string, Record<number, string>> = {
  'base': {1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4', 5: 'grid-cols-5', 6: 'grid-cols-6'},
  'sm:': {1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4', 5: 'sm:grid-cols-5', 6: 'sm:grid-cols-6'},
  'md:': {1: 'md:grid-cols-1', 2: 'md:grid-cols-2', 3: 'md:grid-cols-3', 4: 'md:grid-cols-4', 5: 'md:grid-cols-5', 6: 'md:grid-cols-6'},
  'lg:': {1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-6'},
  'xl:': {1: 'xl:grid-cols-1', 2: 'xl:grid-cols-2', 3: 'xl:grid-cols-3', 4: 'xl:grid-cols-4', 5: 'xl:grid-cols-5', 6: 'xl:grid-cols-6'},
};
export function SimpleGrid({ cols = 1, spacing = 'md', verticalSpacing, children, className, style: own, ...props }: P) {
  const [style, rest] = split(props);
  const spec = typeof cols === 'object' ? cols : { base: cols };
  const classes = Object.entries(spec).map(([bp, n]) => COLS[bp === 'xs' ? 'base' : bp]?.[n as number]);
  return (
    <div className={joined('grid', ...classes, className)} style={{ columnGap: px(typeof spacing === 'object' ? spacing.base ?? 'md' : spacing), rowGap: px(verticalSpacing ?? (typeof spacing === 'object' ? spacing.base ?? 'md' : spacing)), ...style, ...own }} {...rest}>{children}</div>
  );
}

export function ScrollArea({ children, mah, style: own, ...props }: P) {
  const [style, rest] = split(props);
  return <div style={{ overflow: 'auto', maxHeight: length(mah), ...style, ...own }} {...rest}>{children}</div>;
}
ScrollArea.Autosize = ScrollArea;

export function Card({ children, padding = 'lg', className, style: own, withBorder: _b, radius: _r, shadow: _s, ...props }: P) {
  const [style, rest] = split(props);
  return <Surface className={joined('min-w-0 rounded-xl', className)} style={{ padding: px(padding), ...style, ...own }} {...rest}>{children}</Surface>;
}

export function List({ children, type, size: s, style: own, ...props }: P) {
  const [style, rest] = split(props);
  const Tag = type === 'ordered' ? 'ol' : 'ul';
  return <Tag style={{ margin: 0, paddingLeft: 20, fontSize: FONT[s] ?? '0.875rem', ...style, ...own }} {...rest}>{children}</Tag>;
}
List.Item = function ListItem({ children }: P) { return <li>{children}</li>; };

// Actions
const kumoVariant = (v: string | undefined, danger: boolean) => {
  if (danger) return !v || v === 'filled' || v === 'gradient' ? 'destructive' : 'secondary-destructive';
  return !v || v === 'filled' || v === 'gradient' ? 'primary' : v === 'subtle' || v === 'transparent' ? 'ghost' : 'secondary';
};
/**
 * The one button, Kumo's. Hierarchy: `filled` (default) is the view's one primary action, `default`/`outline` the secondary,
 * `subtle` the tertiary text button. `disabledReason` says why a disabled action is off, in a tooltip.
 */
export function Button({ variant, color: c, size: s, leftSection, rightSection, loading, fullWidth, children, className, style: own, component, disabledReason, href, ...props }: P) {
  const [style, rest] = split(props);
  const small = typeof s === 'string' && (s.startsWith('compact') || s === 'xs');
  const danger = !!className?.includes('btn-danger') || c === 'red';
  const shared = {
    variant: kumoVariant(variant, danger), size: small ? 'sm' : s === 'lg' || s === 'xl' ? 'lg' : 'base',
    className: joined(fullWidth && 'w-full', className), style: { ...style, ...own },
  } as const;
  const body = <>{typeof children === 'string' ? titleCase(children) : children}{rightSection && <span className="kumo-end">{rightSection}</span>}</>;
  const button = (component === 'a' || href)
    ? <KumoLinkButton {...shared} href={href} icon={leftSection} external={rest.target === '_blank'} {...rest}>{body}</KumoLinkButton>
    : <KumoButton {...shared} icon={leftSection} loading={loading || undefined} {...rest}>{body}</KumoButton>;
  if (!rest.disabled || !disabledReason) return button;
  return <KumoTooltip content={disabledReason} render={<span className={fullWidth ? 'flex' : 'inline-flex'}>{button}</span>} />;
}

/** An icon-only button; `aria-label` names it. */
export function ActionIcon({ children, variant: _v, color: c, size: s, radius: _r, className, ...props }: P) {
  const [, rest] = split(props);
  return (
    <KumoButton shape="square" variant={c === 'red' ? 'secondary-destructive' : 'ghost'} size={s === 'xs' ? 'sm' : s === 'xl' ? 'lg' : 'base'}
      icon={children} className={className} {...(rest as { 'aria-label': string })} />
  );
}

export function UnstyledButton({ children, component = 'button', ...rest }: P) {
  const Tag = component;
  return <Tag type={component === 'button' ? 'button' : undefined} {...rest} className={`unstyled-button ${rest.className ?? ''}`}>{children}</Tag>;
}

export function Anchor({ children, size: s, component, underline: _u, className, style: own, ...props }: P) {
  const [style, rest] = split(props);
  if (component === 'button') {
    return <button type="button" className={joined('cursor-pointer border-0 bg-transparent p-0 text-kumo-link underline underline-offset-2', className)} style={{ fontSize: s ? FONT[s] : 'inherit', ...style, ...own }} {...rest}>{children}</button>;
  }
  return <KumoLink className={className} style={{ fontSize: s ? FONT[s] : 'inherit', ...style, ...own }} {...rest}>{children}</KumoLink>;
}

// Badges, Kumo's: a grey one is secondary, a toned one takes the matching semantic variant
const BADGE: Record<string, 'error' | 'warning' | 'success' | 'info' | 'secondary'> = {
  red: 'error', yellow: 'warning', orange: 'warning', green: 'success', teal: 'success', blue: 'info', indigo: 'info', gray: 'secondary',
};
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to']);
const titleCase = (text: string) => text.replace(/(^|\s)([a-z]+)/g, (m, sp: string, w: string, at: number) => (at > 0 && SMALL.has(w) ? m : sp + w[0].toUpperCase() + w.slice(1)));
/** Status words in capitals per word: "active" and "ACTIVE" read Active, "past due" reads Past Due; a version or an id is left as written. */
const capitalize = (text: string) => text.split(' ').map((w) => {
  if (/^[A-Z_]{2,}$/.test(w)) w = w.toLowerCase();
  return /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w;
}).join(' ').replaceAll('_', ' ');

export function Badge({ children, color: c = 'gray', variant, leftSection: _l, size: _s, component: _c, ...props }: P) {
  const [, rest] = split(props);
  return <KumoBadge variant={variant === 'outline' ? 'outline' : BADGE[c] ?? 'secondary'} {...rest}>{typeof children === 'string' ? capitalize(children) : children}</KumoBadge>;
}

export function Tooltip({ label, children, disabled, position = 'top', multiline: _m, maw: _w, withArrow: _a, openDelay: _d, events: _e, offset: _o }: P) {
  if (disabled || !label) return children;
  const child = isValidElement(children) ? children : <span>{children}</span>;
  return <KumoTooltip content={label} side={position} render={child as any} />;
}

// Notices
const BANNER: Record<string, 'default' | 'alert' | 'error'> = { red: 'error', yellow: 'alert', orange: 'alert' };
export function Alert({ color: c = 'blue', title, children, onClose, withCloseButton, closeButtonLabel, icon, action, variant: _v, className, ...props }: P) {
  const [style, rest] = split(props);
  const close = (onClose || withCloseButton) && (
    <KumoButton shape="square" variant="ghost" size="sm" icon={<X size={14} />} aria-label={closeButtonLabel ?? 'Close'} onClick={onClose} />
  );
  return (
    <Banner variant={BANNER[c] ?? 'default'} icon={icon} title={title ?? undefined} description={children}
      action={action || close ? <>{action}{close}</> : undefined} className={className} style={style} {...rest} />
  );
}

// Fields: Kumo's own label, description and error
const hint = (error: unknown) => (typeof error === 'string' ? error : undefined);
const sizeOf = (s: unknown) => (s === 'dense' || s === 'xs' ? 'sm' : 'base') as 'sm' | 'base';
function fieldProps({ label, description, error, required, withAsterisk, size: s, w, maw, miw, flex, style, className, ...rest }: P) {
  const [more, other] = split(rest);
  const drop = ['thousandSeparator', 'hideControls', 'clampBehavior', 'startValue', 'autosize', 'checkIconPosition', 'comboboxProps', 'searchable',
    'maxDropdownHeight', 'withinPortal', 'leftSectionPointerEvents', 'rightSectionPointerEvents', 'maxTags', 'splitChars', 'acceptValueOnBlur',
    'hiddenInputProps', 'allowDuplicates', 'clearButtonProps', 'withCheckIcon', 'leftSectionWidth', 'labelProps', 'descriptionProps', 'errorProps',
    'wrapperProps', 'inputWrapperOrder', 'styles', 'rightSectionWidth', 'variant', 'radius', 'leftSection', 'rightSection'];
  for (const k of drop) delete other[k];
  return {
    label, description, required: required || withAsterisk, size: sizeOf(s), error: hint(error), variant: error ? 'error' : undefined,
    className, style: { width: length(w), maxWidth: length(maw), minWidth: length(miw), flex, ...more, ...style },
    rest: other,
  };
}

export function TextInput(props: P) {
  const { rest, ...f } = fieldProps(props);
  const { leftSection } = props;
  if (leftSection) {
    const { label, description, error, ...box } = f;
    return (
      <InputGroup label={label} description={description} error={error ? { message: error, match: true } : undefined} size={box.size} className={box.className} style={box.style}>
        <InputGroup.Addon>{leftSection}</InputGroup.Addon>
        <InputGroup.Input {...rest} />
      </InputGroup>
    );
  }
  return <Input {...(f as P)} {...rest} />;
}

export function PasswordInput(props: P) {
  const { rest, ...f } = fieldProps(props);
  const { onChange, ...more } = rest;
  return <SensitiveInput {...(f as P)} {...more} onChange={onChange} />;
}

export function Textarea({ minRows = 3, maxRows, autosize: _a, ...props }: P) {
  const { rest, ...f } = fieldProps(props);
  return <InputArea minRows={minRows} maxRows={maxRows} {...(f as P)} {...rest} />;
}

export function NumberInput({ onChange, value, suffix, allowDecimal: _d, allowNegative: _n, decimalScale: _s, hideControls: _h, clampBehavior: _c, ...props }: P) {
  const { rest, label, description, error, ...f } = fieldProps(props);
  const change = (e: P) => { const v = e.target.value; onChange?.(v === '' ? '' : Number(v)); };
  return (
    <InputGroup label={label} description={description} error={error ? { message: error, match: true } : undefined} size={f.size} className={f.className} style={f.style}>
      <InputGroup.Input type="number" inputMode="numeric" value={value ?? ''} onChange={change} {...rest} />
      {suffix && <InputGroup.Addon align="end">{String(suffix).trim()}</InputGroup.Addon>}
    </InputGroup>
  );
}

// Choices
type Option = { value: string; label: ReactNode; description?: ReactNode; disabled?: boolean; group?: string };
export type SelectProps = P;
const options = (data: unknown): Option[] => {
  const out: Option[] = [];
  for (const item of (data as unknown[]) ?? []) {
    if (typeof item === 'string') out.push({ value: item, label: item });
    else if (item && typeof item === 'object' && 'items' in (item as P)) {
      for (const sub of options((item as P).items)) out.push({ ...sub, group: (item as P).group });
    } else if (item) out.push({ ...(item as Option), value: String((item as P).value) });
  }
  return out;
};

const NONE = '__none__';
export function Select({ data, value, onChange, placeholder, clearable, name, disabled, renderOption: _ro, allowDeselect: _ad, nothingFoundMessage: _nf, filter: _f, ...props }: P) {
  const { rest, label, description, error, ...f } = fieldProps(props);
  const list = options(data);
  const items = [...(clearable ? [{ label: 'None', value: NONE }] : []), ...list.map((o) => ({ label: o.group ? <>{o.label}</> : o.label, value: o.value }))];
  return (
    <div className={joined('[&_button]:w-full [&_div]:w-full [&>*]:w-full', f.className)} style={f.style}><KumoSelect label={label} hideLabel={!label} description={description} error={error} size={f.size} name={name}
      disabled={disabled} placeholder={placeholder} value={value ?? null} items={items} aria-label={rest['aria-label']}
      onValueChange={(v: string | null) => { const next = v === NONE ? null : v; onChange?.(next, list.find((o) => o.value === next)); }} /></div>
  );
}

export function TagsInput({ onChange, value, ...props }: P) {
  const { rest, ...f } = fieldProps(props);
  return <TagInput {...(f as P)} value={value ?? []} onValueChange={(v: string[]) => onChange?.(v.map((t) => t.trim()).filter(Boolean))} placeholder={rest.placeholder} disabled={rest.disabled} />;
}

const asChange = (checked: boolean) => ({ currentTarget: { checked }, target: { checked } });

const CheckGroup = createContext<{ value: string[]; toggle: (v: string) => void } | null>(null);
export function Checkbox({ label, checked, onChange, value, disabled, error, indeterminate, size: _s, color: _c, radius: _r, description, className, ...props }: P) {
  const group = useContext(CheckGroup);
  const [style, rest] = split(props);
  const on = group ? group.value.includes(value) : !!checked;
  return (
    <span className={joined('inline-flex flex-col gap-0.5', className)} style={style}>
      <KumoCheckbox label={label ?? <span className="sr-only">{rest['aria-label']}</span>} checked={on} indeterminate={indeterminate} disabled={disabled} value={value}
        variant={error ? 'error' : undefined} onCheckedChange={(v: boolean) => (group ? group.toggle(value) : onChange?.(asChange(v)))} aria-label={rest['aria-label']} />
      {description && <small className="pl-6 text-xs text-kumo-subtle">{description}</small>}
    </span>
  );
}

export function Switch({ label, description, checked, onChange, disabled, size: _s, color: _c, labelPosition: _l, className, ...props }: P) {
  const [style, rest] = split(props);
  // A click on a switch never reaches the row or card around it
  return (
    <span role="presentation" className={joined('inline-flex flex-col gap-1', className)} style={style} onClick={(e) => e.stopPropagation()}>
      <KumoSwitch label={label} checked={!!checked} disabled={disabled} onCheckedChange={(v: boolean) => onChange?.(asChange(v))} aria-label={rest['aria-label']} />
      {description && <small className="text-xs text-kumo-subtle">{description}</small>}
    </span>
  );
}

/**
 * The standard edit actions for a page header: a muted "Unsaved changes" line while dirty, Discard (outlined) and Save
 * (primary), both off until something changed (a `create` form keeps them on), Save spinning while it saves. Leaving a
 * dirty page asks the browser first. Use it through Page's `dirty`, `onSave`, `onDiscard`, `saving` props; never a floating bar.
 */
export function DirtyActions({ dirty, saving, ready = true, create, onSave, onDiscard, saveLabel = 'Save', discardLabel = 'Discard', hint: why }: P) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const on = !!(dirty || create);
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      {(dirty || why) && <span role="status" className="text-sm text-kumo-subtle">{why ?? 'Unsaved changes'}</span>}
      <Button variant="default" disabled={!on || saving} onClick={onDiscard}>{discardLabel}</Button>
      <Button loading={saving} disabled={!on || !ready} disabledReason={on && !ready ? why : undefined} onClick={onSave}>{saveLabel}</Button>
    </div>
  );
}

export function SegmentedControl({ data, value, onChange, size: _s, fullWidth, ...rest }: P) {
  const list = options(data);
  return (
    <KumoTabs variant="segmented" tabs={list.map((o) => ({ value: o.value, label: o.label }))} value={value} onValueChange={(v: string) => onChange?.(v)}
      className={fullWidth ? 'w-full' : undefined} aria-label={rest['aria-label']} />
  );
}

// Popovers: a target that opens a surface under it
const PopCtx = createContext<{ width?: unknown; position?: string; offset?: number }>({});
export function Popover({ children, opened, onChange, width, position = 'bottom', offset = 8 }: P) {
  const [side, align = 'center'] = String(position).split('-');
  return (
    <PopCtx.Provider value={{ width, position: `${side}-${align}`, offset }}>
      <KumoPopover.Root open={opened} onOpenChange={(o: boolean) => onChange?.(o)}>{children}</KumoPopover.Root>
    </PopCtx.Provider>
  );
}
// The target is wrapped, so the surface always has an element to hang from
Popover.Target = function PopoverTarget({ children }: P) {
  if (isValidElement(children)) return <KumoPopover.Trigger render={children} />;
  // oxlint-disable-next-line jsx-a11y/control-has-associated-label
  return <KumoPopover.Trigger nativeButton={false} render={<span className="inline-flex" role="button" tabIndex={0} />}>{children}</KumoPopover.Trigger>;
};
Popover.Dropdown = function PopoverDropdown({ children, p, className, ...rest }: P) {
  const ctx = useContext(PopCtx);
  const [side, align] = String(ctx.position ?? 'bottom-center').split('-') as ['top' | 'bottom', 'start' | 'center' | 'end'];
  return (
    <KumoPopover.Portal>
      <KumoPopover.Positioner side={side} align={align} sideOffset={ctx.offset}>
        <KumoPopover.Popup className={className} style={{ width: length(ctx.width), maxWidth: 'calc(100vw - 24px)', padding: px(p ?? 'sm') }} role={rest.role} aria-label={rest['aria-label']}>
          {children}
        </KumoPopover.Popup>
      </KumoPopover.Positioner>
    </KumoPopover.Portal>
  );
};

// Dialogs
const DIALOG: Record<string, 'sm' | 'base' | 'lg' | 'xl'> = { xs: 'sm', sm: 'sm', md: 'base', lg: 'lg', xl: 'xl' };
export function Modal({ opened, onClose, title, children, size: s = 'md', withCloseButton = true, closeOnClickOutside: _o, closeOnEscape: _e,
  fullScreen: _f, centered: _c, radius: _r, overlayProps: _ov, trapFocus: _t, returnFocus: _rf }: P) {
  return (
    <KumoDialog.Root open={!!opened} onOpenChange={(o: boolean) => { if (!o) onClose?.(); }}>
      <KumoDialog size={DIALOG[s] ?? 'base'} className="!top-1/2 -translate-y-1/2 sm:!top-1/2">
        {(title || withCloseButton) && (
          <div className="flex items-start justify-between gap-4 px-6 pt-5">
            <KumoDialog.Title render={<div className="text-lg font-semibold text-kumo-strong" />}>{title}</KumoDialog.Title>
            {withCloseButton && (
              <KumoDialog.Close aria-label="Close" render={(p: P) => <KumoButton {...p} variant="ghost" shape="square" icon={<X size={16} />} aria-label="Close" />} />
            )}
          </div>
        )}
        <div className="px-6 pb-6 pt-4">{children}</div>
      </KumoDialog>
    </KumoDialog.Root>
  );
}

// A plain element that takes the style shorthands and an `sx`
export function Box({ component, children, className, style: own, ...props }: P) {
  const [style, rest] = split(props);
  const Tag = component ?? 'div';
  return <Tag className={className} style={{ ...style, ...own }} {...rest}>{children}</Tag>;
}

export function Code({ children, block }: P) {
  return block ? <pre className="code">{children}</pre> : <code className="inline-code">{children}</code>;
}

export function Highlight({ children, highlight, size: s, lineClamp, ...props }: P) {
  const text = String(children ?? '');
  const words = (Array.isArray(highlight) ? highlight : [highlight]).filter(Boolean).map((w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = words.length ? text.split(new RegExp(`(${words.join('|')})`, 'gi')) : [text];
  return <Text size={s ?? 'md'} lineClamp={lineClamp} {...props}>{parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}</Text>;
}

export function Loader({ size: s = 'md' }: P) {
  const n = typeof s === 'number' ? s : ({ xs: 14, sm: 18, md: 24, lg: 32, xl: 40 } as P)[s] ?? 24;
  return <KumoLoader size={n} aria-label="Loading" />;
}

export function Skeleton({ height = 16, width = '100%', circle, visible = true, children, component, display, className, style: own, ...props }: P) {
  const [style, rest] = split(props);
  if (!visible) return children ?? null;
  const Tag = component ?? 'div';
  return <Tag className={joined('animate-pulse bg-kumo-fill', circle ? 'rounded-full' : 'rounded-md', className)} aria-hidden="true"
    style={{ height: length(height), width: length(circle ? height : width), display, ...style, ...own }} {...rest} />;
}

export function Collapse({ expanded, in: open, children }: P) {
  const on = !!(expanded ?? open);
  return on ? <div>{children}</div> : null;
}

export function Spoiler({ maxHeight = 120, showLabel = 'Show More', hideLabel = 'Show Less', children, className }: P) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <div style={{ maxHeight: open ? 'none' : maxHeight, overflow: 'hidden' }}>{children}</div>
      <Anchor component="button" size="sm" className="mt-2" onClick={() => setOpen((o: boolean) => !o)}>{open ? hideLabel : showLabel}</Anchor>
    </div>
  );
}

/** A form's actions, right under it: the buttons, and when the main one is off a muted line saying what is missing. */
export function FormActions({ children, hint: why, align = 'flex-start' }: P) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-3" style={{ justifyContent: align }} aria-describedby={why ? id : undefined}>
      {children}
      {why && <span id={id} className="text-sm text-kumo-subtle">{why}</span>}
    </div>
  );
}

Button.Group = function ButtonGroup({ children }: P) {
  return <div className="inline-flex flex-wrap gap-2">{children}</div>;
};

export function PinInput({ length: size = 6, value, onChange, error, disabled, autoFocus, type: _t, ...rest }: P) {
  return (
    <Input value={value ?? ''} disabled={disabled} autoFocus={autoFocus} variant={error ? 'error' : undefined} inputMode="numeric" maxLength={size}
      autoComplete="one-time-code" aria-labelledby={rest['aria-labelledby']} aria-label={rest['aria-label']} className="max-w-64 text-center font-mono tracking-[0.5em]"
      onChange={(e: P) => onChange?.(String(e.target.value).replace(/\D/g, '').slice(0, size))} />
  );
}

// Chips: a pill that is on or off, alone or in a group
const ChipGroupCtx = createContext<{ value: string | string[]; toggle: (v: string) => void } | null>(null);
export function Chip({ value, checked, onChange, children, className }: P) {
  const group = useContext(ChipGroupCtx);
  const on = group ? (Array.isArray(group.value) ? group.value.includes(value) : group.value === value) : !!checked;
  return (
    <button type="button" aria-pressed={on} className={joined('cursor-pointer rounded-full border px-3 py-1 text-sm', on
      ? 'border-kumo-brand bg-kumo-brand text-white' : 'border-kumo-hairline bg-transparent text-kumo-default hover:bg-kumo-tint', className)}
    onClick={() => (group ? group.toggle(value) : onChange?.(!on))}>{children}</button>
  );
}
Chip.Group = function ChipGroup({ value, onChange, multiple, children }: P) {
  const toggle = (v: string) => {
    if (multiple) onChange?.((value as string[]).includes(v) ? (value as string[]).filter((x) => x !== v) : [...value, v]);
    else onChange?.(v);
  };
  return <ChipGroupCtx.Provider value={{ value, toggle }}><div className="flex flex-wrap gap-2">{children}</div></ChipGroupCtx.Provider>;
};

Checkbox.Group = function CheckboxGroup({ label, description, error, value = [], onChange, children, ...rest }: P) {
  const toggle = (v: string) => onChange?.(value.includes(v) ? value.filter((x: string) => x !== v) : [...value, v]);
  return (
    <CheckGroup.Provider value={{ value, toggle }}>
      <div role="group" aria-label={rest['aria-label'] ?? (typeof label === 'string' ? label : undefined)} className="flex flex-col gap-2">
        {label && <div className="text-sm font-medium text-kumo-default">{label}</div>}
        {description && <div className="text-xs text-kumo-subtle">{description}</div>}
        <div className="flex flex-col gap-2">{children}</div>
        {typeof error === 'string' && <div className="text-xs text-kumo-danger">{error}</div>}
      </div>
    </CheckGroup.Provider>
  );
};

// Pickers: a list to choose from, with a search; several at once for the multiple kind
function Picker({ multiple, data, value, onChange, placeholder, limit, nothingFoundMessage, renderOption: _ro, filter: _f, ...props }: P) {
  const { rest, label, description, error, ...f } = fieldProps(props);
  const list = options(data).slice(0, limit ?? 200);
  const pick = (v: unknown) => (multiple ? onChange?.((v as Option[]).map((o) => o.value)) : onChange?.((v as Option | null)?.value ?? null));
  const chosen = multiple ? list.filter((o) => (value ?? []).includes(o.value)) : list.find((o) => o.value === value) ?? null;
  return (
    <div className={joined('[&>*]:w-full', f.className)} style={f.style}>
      <Combobox items={list} value={chosen} onValueChange={pick} multiple={multiple} label={label} description={description} error={error} size={f.size}
        itemToStringLabel={(o: Option) => (typeof o?.label === 'string' ? o.label : o?.value)} disabled={rest.disabled} aria-label={rest['aria-label']}>
        {multiple ? <Combobox.TriggerMultipleWithInput aria-label={typeof label === 'string' ? label : rest['aria-label'] ?? placeholder} placeholder={placeholder} renderItem={(o: unknown) => (o as Option).label} /> : <Combobox.TriggerInput aria-label={typeof label === 'string' ? label : rest['aria-label'] ?? placeholder} placeholder={placeholder} />}
        <Combobox.Content>
          <Combobox.Empty>{nothingFoundMessage ?? 'Nothing found'}</Combobox.Empty>
          <Combobox.List>{(o: Option) => <Combobox.Item key={o.value} value={o}>{o.label}</Combobox.Item>}</Combobox.List>
        </Combobox.Content>
      </Combobox>
          </div>
  );
}
export function MultiSelect(props: P) { return <Picker multiple {...props} />; }
export function Autocomplete(props: P) { return <Picker {...props} />; }

// Tabs: a tab strip over a divider; the panel shows the one chosen
const TabsCtx = createContext<{ value: string | null; set: (v: string) => void; id: string }>({ value: null, set: () => undefined, id: '' });
export function Tabs({ value, defaultValue, onChange, children, id, className, ...rest }: P) {
  const [own, setOwn] = useState(defaultValue ?? null);
  const auto = useId();
  const current = value !== undefined ? value : own;
  const set = (v: string) => { if (value === undefined) setOwn(v); onChange?.(v); };
  return <TabsCtx.Provider value={{ value: current, set, id: id ?? auto }}><div className={className} aria-label={rest['aria-label']}>{children}</div></TabsCtx.Provider>;
}
Tabs.List = function TabsList({ children, className }: P) {
  const ctx = useContext(TabsCtx);
  return <div role="tablist" className={joined('flex max-w-full gap-1 overflow-x-auto border-b border-kumo-hairline', className)} data-tabs-id={ctx.id}>{children}</div>;
};
Tabs.Tab = function TabsTab({ value, children, leftSection, className, ...rest }: P) {
  const ctx = useContext(TabsCtx);
  const on = ctx.value === value;
  return (
    <button type="button" role="tab" aria-selected={on} id={`${ctx.id}-tab-${value}`} onClick={() => ctx.set(value)}
      className={joined('-mb-px inline-flex cursor-pointer items-center gap-2 whitespace-nowrap border-0 border-b-2 bg-transparent px-3 py-2 text-sm font-medium',
        on ? 'border-kumo-brand text-kumo-default' : 'border-transparent text-kumo-subtle hover:text-kumo-default', className)} {...rest}>
      {leftSection}{children}
    </button>
  );
};
Tabs.Panel = function TabsPanel({ value, children, pt, className, ...props }: P) {
  const ctx = useContext(TabsCtx);
  const [style] = split(props);
  if (ctx.value !== value) return null;
  return <div role="tabpanel" aria-labelledby={`${ctx.id}-tab-${value}`} className={className} style={{ paddingTop: px(pt), ...style }}>{children}</div>;
};

// Menus: a target that opens a list of actions under it
const MenuCtx = createContext<{ width?: unknown; position?: string }>({});
export function Menu({ children, width, position, opened, onChange }: P) {
  return (
    <MenuCtx.Provider value={{ width, position }}>
      <DropdownMenu open={opened} onOpenChange={(o: boolean) => onChange?.(o)}>{children}</DropdownMenu>
    </MenuCtx.Provider>
  );
}
Menu.Target = function MenuTarget({ children }: P) {
  return <DropdownMenu.Trigger render={isValidElement(children) ? children : <span>{children}</span>} />;
};
Menu.Dropdown = function MenuDropdown({ children }: P) {
  const ctx = useContext(MenuCtx);
  const align = String(ctx.position ?? 'bottom-end').split('-')[1] ?? 'center';
  return <DropdownMenu.Content align={align as 'end'} style={{ width: length(ctx.width), maxWidth: 'calc(100vw - 32px)' }}>{children}</DropdownMenu.Content>;
};
Menu.Item = function MenuItemKit({ children, leftSection, rightSection, onClick, component, color: c, closeMenuOnClick: _c, size: _s, ...rest }: P) {
  const item = { icon: leftSection, variant: c === 'red' ? 'danger' : 'default', onClick } as const;
  if (component === 'a' || rest.href) return <DropdownMenu.LinkItem {...item} href={rest.href} {...(rest.target ? { target: rest.target } : {})}>{children}{rightSection}</DropdownMenu.LinkItem>;
  return <DropdownMenu.Item {...item} disabled={rest.disabled}>{children}{rightSection}</DropdownMenu.Item>;
};
Menu.Divider = function MenuDivider() { return <DropdownMenu.Separator />; };
Menu.Label = function MenuLabel({ children }: P) { return <DropdownMenu.Label>{children}</DropdownMenu.Label>; };

/** A side sheet: a dialog docked to one edge. */
export function Drawer({ opened, onClose, position = 'right', size: s = 'md', title, withCloseButton = true, children, classNames }: P) {
  const width = typeof s === 'string' && s in ({ xs: 1, sm: 1, md: 1, lg: 1, xl: 1 } as P) ? ({ xs: 320, sm: 380, md: 440, lg: 620, xl: 780 } as P)[s] : s;
  return (
    <KumoDialog.Root open={!!opened} onOpenChange={(o: boolean) => { if (!o) onClose?.(); }}>
      <KumoDialog className={joined('!fixed !top-0 !m-0 !h-dvh !max-h-none !rounded-none', position === 'left' ? '!left-0 !right-auto' : '!right-0 !left-auto', classNames?.content)}
        style={{ width: `min(${typeof width === 'number' ? `${width}px` : width}, 100vw)`, transform: 'none' }}>
        {(title || withCloseButton) && (
          <div className="flex items-center gap-3 border-b border-kumo-hairline px-6 py-4">
            <KumoDialog.Title render={<div className="min-w-0 flex-1 text-lg font-semibold text-kumo-strong" />}>{title}</KumoDialog.Title>
            {withCloseButton && <KumoDialog.Close aria-label="Close" render={(p: P) => <KumoButton {...p} variant="ghost" shape="square" icon={<X size={16} />} aria-label="Close" />} />}
          </div>
        )}
        <div className={joined('h-full overflow-y-auto p-6', classNames?.body)}>{children}</div>
      </KumoDialog>
    </KumoDialog.Root>
  );
}

// An accordion: each item a header that opens its panel
export function Accordion({ children }: P) { return <div className="kit-accordion flex flex-col gap-2">{children}</div>; }
Accordion.Item = function AccordionItem({ children }: P) {
  return <KumoCollapsible.Root className="rounded-xl border border-kumo-hairline bg-kumo-base">{children}</KumoCollapsible.Root>;
};
Accordion.Control = function AccordionControl({ children }: P) {
  return (
    <KumoCollapsible.Trigger className="flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-6 py-4 text-left text-kumo-default">
      <span className="flex min-w-0 flex-col gap-0.5">{children}</span><ChevronDown size={16} />
    </KumoCollapsible.Trigger>
  );
};
Accordion.Panel = function AccordionPanel({ children }: P) { return <KumoCollapsible.Panel><div className="px-6 pb-5">{children}</div></KumoCollapsible.Panel>; };

export function useMediaQuery(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const sync = () => setMatch(list.matches);
    sync();
    list.addEventListener('change', sync);
    return () => list.removeEventListener('change', sync);
  }, [query]);
  return match;
}

// A text element that takes `sx`: a paragraph unless `component` says otherwise
export function Typography({ component = 'p', children, className, style: own, variant: _v, ...props }: P) {
  const [style, rest] = split(props);
  const Tag = component;
  return <Tag className={className} style={{ margin: 0, ...style, ...own }} {...rest}>{children}</Tag>;
}

// A button with no look of its own: the caller's class draws it
export function ButtonBase({ component = 'button', children, className, disableRipple: _r, ...rest }: P) {
  const Tag = component;
  return <Tag type={component === 'button' ? 'button' : undefined} className={joined('cursor-pointer border-0 bg-transparent p-0 text-inherit', className)} {...rest}>{children}</Tag>;
}
