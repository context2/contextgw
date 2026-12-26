// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The console's building blocks on MUI: the names and props the pages were written against, drawn with
// the component library, so every page takes the console's look and the theme's breakpoints without a rewrite of its logic.
// oxlint-disable typescript/no-explicit-any -- each block takes the open set of props its callers pass
import {
  Accordion as MuiAccordion, AccordionDetails, AccordionSummary, Alert as MuiAlert, AlertTitle, Autocomplete as MuiAutocomplete,
  Box, Button as MuiButton, Card as MuiCard, Checkbox as MuiCheckbox, Chip as MuiChip, CircularProgress, Collapse as MuiCollapse,
  Dialog, DialogContent, DialogTitle, Divider, Drawer as MuiDrawer, FormControlLabel, FormGroup, FormHelperText, FormLabel,
  IconButton, InputAdornment, Link, ListSubheader, Menu as MuiMenu, MenuItem, Popover as MuiPopover, Skeleton as MuiSkeleton,
  Switch as MuiSwitch, Tab, Tabs as MuiTabs, TextField, ToggleButton, ToggleButtonGroup, Tooltip as MuiTooltip, Typography,
  useMediaQuery as useMuiMediaQuery,
} from '@wso2/oxygen-ui';
import { Check, ChevronDown, Eye, EyeOff, X } from '../icons';
import {
  Children, type ReactElement, type ReactNode, cloneElement, createContext, isValidElement, useContext, useEffect, useId,
  useState,
} from 'react';

type Fn = (...args: any[]) => any;
// Open props, with the callbacks typed so a caller's handler gets its arguments
interface P {
  [key: string]: any;
  onChange?: Fn; onClick?: Fn; onClose?: Fn; onKeyDown?: Fn; renderOption?: Fn; filter?: Fn; onOpen?: Fn; onBlur?: Fn; onFocus?: Fn;
  onSearchChange?: Fn; onDropdownOpen?: Fn; onOptionSubmit?: Fn; onMouseEnter?: Fn; onMouseLeave?: Fn;
}

// Spacing and type sizes, the scale the pages were written in
const SPACE: Record<string, number> = { xs: 10, sm: 12, md: 16, lg: 20, xl: 32 };
const FONT: Record<string, string> = { xs: '0.75rem', sm: '0.8125rem', md: '0.875rem', lg: '1rem', xl: '1.125rem' };
const px = (v: unknown) => (typeof v === 'number' ? `${v}px` : typeof v === 'string' && v in SPACE ? `${SPACE[v]}px` : v);
const size = (v: unknown) => (typeof v === 'number' ? `${v}px` : v);
const COLOR: Record<string, string> = {
  dimmed: 'text.secondary', gray: 'text.secondary', red: 'error.main', green: 'success.main', teal: 'success.main', yellow: 'warning.main',
  orange: 'warning.main', blue: 'primary.main', indigo: 'primary.main', violet: 'secondary.main', white: 'common.white', black: 'text.primary',
};
const color = (v: unknown) => (typeof v === 'string' ? COLOR[v] ?? v : v);
const SPACING_KEYS: Record<string, string> = {
  m: 'm', mt: 'mt', mb: 'mb', ml: 'ml', mr: 'mr', mx: 'mx', my: 'my', p: 'p', pt: 'pt', pb: 'pb', pl: 'pl', pr: 'pr', px: 'px', py: 'py',
};
const SIZE_KEYS: Record<string, string> = { w: 'width', h: 'height', maw: 'maxWidth', mah: 'maxHeight', miw: 'minWidth', mih: 'minHeight' };

/** Splits the style shorthands off a block's props into an `sx`, leaving the rest to pass on. */
function split(props: P): [P, P] {
  const sx: P = {};
  const rest: P = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k in SPACING_KEYS) sx[SPACING_KEYS[k]] = px(v);
    else if (k in SIZE_KEYS) sx[SIZE_KEYS[k]] = size(v);
    else if (k === 'c') sx.color = color(v);
    else if (k === 'fz') sx.fontSize = FONT[v as string] ?? size(v);
    else if (k === 'fw') sx.fontWeight = v;
    else if (k === 'ta') sx.textAlign = v;
    else if (k === 'lh') sx.lineHeight = v;
    else if (k === 'tt') sx.textTransform = v;
    else if (k === 'lts') sx.letterSpacing = v;
    else if (k === 'ff') sx.fontFamily = v === 'monospace' ? 'var(--mono)' : v;
    else if (k === 'bg') sx.bgcolor = color(v);
    else if (k === 'flex') sx.flex = v;
    else if (k === 'display') sx.display = v;
    else if (k === 'pos') sx.position = v;
    else if (k === 'opacity') sx.opacity = v;
    else rest[k] = v;
  }
  return [sx, rest];
}
const merge = (sx: P, more?: unknown) => (more ? [sx, ...(Array.isArray(more) ? more : [more])] : sx);

// Text
export function Text({ size: s = 'md', truncate, lineClamp, component = 'p', children, inherit, span, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  const clamp = lineClamp ? { display: '-webkit-box', WebkitLineClamp: lineClamp, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : {};
  const cut = truncate ? { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : {};
  return (
    <Typography component={span ? 'span' : component} variant="inherit"
      sx={merge({ fontSize: inherit ? 'inherit' : FONT[s] ?? size(s), m: 0, lineHeight: 1.55, ...cut, ...clamp, ...sx }, more)} {...rest}>
      {children}
    </Typography>
  );
}

export function Title({ order = 2, children, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  const sizes: Record<number, string> = { 1: '1.75rem', 2: '1.25rem', 3: '1rem', 4: '0.875rem', 5: '0.875rem', 6: '0.8125rem' };
  return <Typography component={`h${order}` as 'h2'} variant="inherit" sx={merge({ fontSize: sizes[order], fontWeight: 500, m: 0, ...sx }, more)} {...rest}>{children}</Typography>;
}

export function Code({ children, block }: P) {
  return block ? <pre className="code">{children}</pre> : <code className="inline-code">{children}</code>;
}

export function Highlight({ children, highlight, size: s, lineClamp, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  const text = String(children ?? '');
  const words = (Array.isArray(highlight) ? highlight : [highlight]).filter(Boolean).map((w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = words.length ? text.split(new RegExp(`(${words.join('|')})`, 'gi')) : [text];
  const clamp = lineClamp ? { display: '-webkit-box', WebkitLineClamp: lineClamp, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : {};
  return (
    <Typography variant="inherit" component="p" sx={merge({ fontSize: FONT[s] ?? '0.875rem', m: 0, ...clamp, ...sx }, more)} {...rest}>
      {parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}
    </Typography>
  );
}

// Layout
const ALIGN: Record<string, string> = { center: 'center', 'flex-start': 'flex-start', 'flex-end': 'flex-end', baseline: 'baseline', stretch: 'stretch', start: 'flex-start', end: 'flex-end' };
export function Group({ gap = 'md', justify, align = 'center', wrap = 'wrap', grow, children, sx: more, component, ...props }: P) {
  const [sx, rest] = split(props);
  return (
    <Box component={component} sx={merge({
      display: 'flex', flexDirection: 'row', alignItems: ALIGN[align] ?? align, flexWrap: wrap, gap: px(gap), justifyContent: justify,
      ...(grow ? { '& > *': { flexGrow: 1 } } : {}), ...sx,
    }, more)} {...rest}>{children}</Box>
  );
}

export function Stack({ gap = 'md', align, justify, children, sx: more, component, ...props }: P) {
  const [sx, rest] = split(props);
  return <Box component={component} sx={merge({ display: 'flex', flexDirection: 'column', gap: px(gap), alignItems: align ? ALIGN[align] ?? align : 'stretch', justifyContent: justify, ...sx }, more)} {...rest}>{children}</Box>;
}

// The pages' breakpoints map onto the theme's: base, sm 600, md 900, lg 1200, xl 1536
const BP: Record<string, string> = { base: 'xs', xs: 'xs', sm: 'sm', md: 'md', lg: 'lg', xl: 'xl' };
const responsive = (v: unknown, f: (x: any) => unknown) => {
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as P).map(([k, x]) => [BP[k] ?? k, f(x)]));
  return f(v);
};
export function SimpleGrid({ cols = 1, spacing = 'md', verticalSpacing, children, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  return (
    <Box sx={merge({
      display: 'grid', gridTemplateColumns: responsive(cols, (n) => `repeat(${n}, minmax(0, 1fr))`), columnGap: responsive(spacing, px),
      rowGap: responsive(verticalSpacing ?? spacing, px), ...sx,
    }, more)} {...rest}>{children}</Box>
  );
}

export function ScrollArea({ children, mah, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  return <Box sx={merge({ overflow: 'auto', maxHeight: size(mah), ...sx }, more)} {...rest}>{children}</Box>;
}
ScrollArea.Autosize = ScrollArea;

export function Card({ children, padding = 'lg', sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  return <MuiCard variant="outlined" sx={merge({ p: px(padding), ...sx }, more)} {...rest}>{children}</MuiCard>;
}

export function Collapse({ expanded, in: open, children, ...rest }: P) {
  return <MuiCollapse in={!!(expanded ?? open)} {...rest}>{children}</MuiCollapse>;
}

export function Spoiler({ maxHeight = 120, showLabel = 'Show more', hideLabel = 'Show less', children, className }: P) {
  const [open, setOpen] = useState(false);
  return (
    <Box className={className}>
      <Box sx={{ maxHeight: open ? 'none' : maxHeight, overflow: 'hidden' }}>{children}</Box>
      <Link component="button" type="button" variant="body2" onClick={() => setOpen((o) => !o)} sx={{ mt: 1 }}>{open ? hideLabel : showLabel}</Link>
    </Box>
  );
}

export function List({ children, type, size: s, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  return <Box component={type === 'ordered' ? 'ol' : 'ul'} sx={merge({ m: 0, pl: 2.5, fontSize: FONT[s] ?? '0.875rem', ...sx }, more)} {...rest}>{children}</Box>;
}
List.Item = function ListItem({ children }: P) { return <li>{children}</li>; };

// Actions
const variantOf = (v?: string) => (!v || v === 'filled' || v === 'gradient' ? 'contained' : v === 'subtle' || v === 'transparent' ? 'text' : 'outlined');
const colorOf = (c?: string, className?: string) => (className?.includes('btn-danger') || c === 'red' ? 'error' : 'primary');
/**
 * The one button. Hierarchy: `filled` (default) is the view's one primary action, `default`/`outline` the secondary,
 * `subtle` the tertiary text button. `disabledReason` says why a disabled action is off, in a tooltip.
 */
export function Button({ variant, color: c, size: s, leftSection, rightSection, loading, fullWidth, children, className, sx: more, component, disabledReason, ...props }: P) {
  const [sx, rest] = split(props);
  const small = typeof s === 'string' && (s.startsWith('compact') || s === 'xs');
  const button = (
    <MuiButton variant={variantOf(variant)} color={variant === 'default' && !className?.includes('btn-danger') && c !== 'red' ? 'inherit' : colorOf(c, className)}
      size={small ? 'small' : s === 'lg' || s === 'xl' ? 'large' : 'medium'} startIcon={leftSection} endIcon={rightSection}
      loading={loading || undefined} fullWidth={fullWidth} className={className} component={component === 'a' ? 'a' : component}
      sx={merge(variant === 'default' ? { borderColor: 'divider', '&:hover': { borderColor: 'primary.main', bgcolor: 'action.hover' }, ...sx } : sx, more)} {...rest}>
      {children}
    </MuiButton>
  );
  if (!rest.disabled || !disabledReason) return button;
  return <MuiTooltip title={disabledReason}><Box component="span" sx={{ display: fullWidth ? 'flex' : 'inline-flex' }}>{button}</Box></MuiTooltip>;
}

Button.Group = function ButtonGroup({ children }: P) {
  return <Box className="button-group" sx={{ display: 'inline-flex', flexWrap: 'wrap', gap: 1 }}>{children}</Box>;
};

export function ActionIcon({ children, variant: _v, color: c, size: s, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  // 40px to hit everywhere; `xs` (inside a field, chip or dense row) is 32px
  return <IconButton size={s === 'xs' ? 'small' : s === 'xl' ? 'large' : 'medium'} color={c === 'red' ? 'error' : 'default'} sx={merge(sx, more)} {...rest}>{children}</IconButton>;
}

export function UnstyledButton({ children, component = 'button', ...rest }: P) {
  const Tag = component;
  return <Tag type={component === 'button' ? 'button' : undefined} {...rest} className={`unstyled-button ${rest.className ?? ''}`}>{children}</Tag>;
}

export function Anchor({ children, size: s, component, sx: more, underline = 'hover', ...props }: P) {
  const [sx, rest] = split(props);
  return (
    <Link component={component ?? 'a'} underline={underline === 'never' ? 'none' : underline === 'always' ? 'always' : 'hover'}
      sx={merge({ fontSize: s ? FONT[s] ?? size(s) : 'inherit', cursor: 'pointer', ...sx }, more)}
      {...(component === 'button' ? { type: 'button' } : {})} {...rest}>{children}</Link>
  );
}

// Badges as chips: outlined in their colour, grey ones filled
const CHIP: Record<string, string> = { red: 'error', green: 'success', teal: 'success', yellow: 'warning', orange: 'warning', blue: 'primary', indigo: 'primary', violet: 'secondary', cyan: 'info', grape: 'secondary' };
export function Badge({ children, color: c = 'gray', variant, leftSection, size: s, component, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  const tone = CHIP[c] ?? 'default';
  return (
    // Text only, as every status in the console reads: the leading icon a caller passes is not drawn
    <MuiChip size="small" color={tone as 'default'} variant={tone === 'default' && variant !== 'outline' ? 'filled' : 'outlined'} data-icon={leftSection ? 'dropped' : undefined}
      label={children} component={component} clickable={!!rest.onClick || component === 'button'}
      sx={merge({ height: s === 'lg' || s === 'xl' ? 28 : 24, fontWeight: 500, maxWidth: '100%',
        ...(tone !== 'default' ? { bgcolor: `rgb(var(--oxygen-palette-${tone}-mainChannel) / 0.1)`, borderColor: `rgb(var(--oxygen-palette-${tone}-mainChannel) / 0.35)` } : {}), ...sx }, more)} {...rest} />
  );
}

export function Loader({ size: s = 'md' }: P) {
  const n = typeof s === 'number' ? s : ({ xs: 14, sm: 18, md: 24, lg: 32, xl: 40 } as P)[s] ?? 24;
  return <CircularProgress size={n} aria-label="Loading" />;
}

export function Skeleton({ height = 16, width = '100%', circle, visible = true, children, component, display, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  if (!visible) return children ?? null;
  return <MuiSkeleton component={component} variant={circle ? 'circular' : 'rounded'} height={height} width={circle ? height : width} sx={merge({ display, ...sx }, more)} {...rest} />;
}

export function Tooltip({ label, children, disabled, position = 'top', maw, openDelay = 300, ...rest }: P) {
  if (disabled || !label) return children;
  const child = isValidElement(children) ? children : <span>{children}</span>;
  return (
    <MuiTooltip title={label} placement={position} arrow enterDelay={openDelay} enterTouchDelay={400}
      slotProps={{ tooltip: { sx: { maxWidth: maw ?? 300 } } }} {...rest}>{child}</MuiTooltip>
  );
}

// Notices
const SEVERITY: Record<string, string> = { red: 'error', yellow: 'warning', orange: 'warning', green: 'success', teal: 'success', blue: 'info', gray: 'info', indigo: 'info' };
export function Alert({ color: c = 'blue', title, children, onClose, withCloseButton, closeButtonLabel, icon, action, variant: _v, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  const closable = !!onClose || withCloseButton;
  const close = closable ? (
    <IconButton aria-label={closeButtonLabel ?? 'Close'} onClick={(e: unknown) => onClose?.(e)}><X size={16} /></IconButton>
  ) : null;
  const trailing = action ? <>{action}{close}</> : undefined;
  return (
    <MuiAlert severity={(SEVERITY[c] ?? 'info') as 'info'} icon={icon} onClose={trailing ? undefined : onClose ?? (withCloseButton ? () => undefined : undefined)}
      action={trailing} slotProps={{ closeButton: { 'aria-label': closeButtonLabel ?? 'Close' } as P }}
      sx={merge(action && !title ? { alignItems: 'center' } : {}, merge(sx, more))} {...rest}>
      {title && <AlertTitle>{title}</AlertTitle>}
      {children}
    </MuiAlert>
  );
}

// Fields: a text field with the label above, the hint under it, an error in its place; `size="dense"` (or xs) is 36px high
const hint = (description: ReactNode, error: unknown) => (typeof error === 'string' || isValidElement(error) ? error : description);
function field({ label, description, error, leftSection, rightSection, required, w, maw, miw, flex, style, className, sx: more, size: s,
  variant: _v, ...props }: P) {
  const [sx, rest] = split(props);
  const dense = s === 'dense' || s === 'xs';
  return {
    // An error left undefined, not false: a field without one keeps no empty line under it
    label, required, error: error ? true : undefined, helperText: hint(description, error), fullWidth: true,
    labelPlacement: (label ? 'top' : undefined) as 'top' | undefined,
    className: [className, dense ? 'kit-dense' : ''].filter(Boolean).join(' ') || undefined, style,
    sx: merge({ width: size(w), maxWidth: size(maw), minWidth: size(miw), flex, ...sx }, more),
    slotProps: {
      input: {
        startAdornment: leftSection ? <InputAdornment position="start">{leftSection}</InputAdornment> : undefined,
        endAdornment: rightSection ? <InputAdornment position="end">{rightSection}</InputAdornment> : undefined,
      },
      htmlInput: { 'aria-label': rest['aria-label'], 'aria-describedby': rest['aria-describedby'], maxLength: rest.maxLength, spellCheck: rest.spellCheck,
        autoCapitalize: rest.autoCapitalize, min: rest.min, max: rest.max, step: rest.step },
    },
    rest,
  };
}
const pass = (rest: P) => {
  const { 'aria-label': _a, 'aria-describedby': _d, maxLength: _m, spellCheck: _s, autoCapitalize: _c, min: _mi, max: _ma, step: _st, ...more } = rest;
  return more;
};

export function TextInput(props: P) {
  const { rest, ...f } = field(props);
  return <TextField size="small" {...(f as P)} {...pass(rest)} />;
}

export function PasswordInput(props: P) {
  const [shown, setShown] = useState(false);
  const { rest, slotProps, ...f } = field(props);
  const toggle = (
    <IconButton size="small" aria-label={shown ? 'Hide' : 'Show'} onClick={() => setShown((s) => !s)}>{shown ? <EyeOff size={16} /> : <Eye size={16} />}</IconButton>
  );
  return (
    <TextField size="small" type={shown ? 'text' : 'password'} {...(f as P)}
      slotProps={{ ...slotProps, input: { ...slotProps.input, endAdornment: <InputAdornment position="end">{toggle}</InputAdornment> } }} {...pass(rest)} />
  );
}

export function Textarea({ minRows = 3, maxRows, ...props }: P) {
  const { rest, ...f } = field(props);
  return <TextField size="small" multiline minRows={minRows} maxRows={maxRows} {...(f as P)} {...pass(rest)} />;
}

export function NumberInput({ onChange, value, suffix, ...props }: P) {
  const { rest, slotProps, ...f } = field(props);
  return (
    <TextField size="small" type="number" value={value ?? ''} {...(f as P)}
      slotProps={{ ...slotProps, input: { ...slotProps.input, endAdornment: suffix ? <InputAdornment position="end">{String(suffix).trim()}</InputAdornment> : slotProps.input.endAdornment } }}
      onChange={(e: P) => { const v = e.target.value; onChange?.(v === '' ? '' : Number(v)); }} {...pass(rest)} />
  );
}

export function PinInput({ length = 6, value, onChange, error, disabled, autoFocus, type: _t, ...rest }: P) {
  return (
    <TextField size="small" value={value ?? ''} error={!!error} disabled={disabled} autoFocus={autoFocus}
      onChange={(e: P) => onChange?.(String(e.target.value).replace(/\D/g, '').slice(0, length))}
      slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: length, autoComplete: 'one-time-code', 'aria-labelledby': rest['aria-labelledby'],
        style: { letterSpacing: '0.5em', textAlign: 'center', fontFamily: 'var(--mono)', fontSize: 20 } } }} sx={{ maxWidth: 260 }} />
  );
}

// Choices
type Option = { value: string; label: ReactNode; description?: ReactNode; disabled?: boolean; group?: string };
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

export function Select({ data, value, onChange, placeholder, renderOption, clearable, name, disabled, ...props }: P) {
  const { rest, ...f } = field(props);
  const list = options(data);
  const items: ReactNode[] = [];
  let group: string | undefined;
  for (const o of list) {
    if (o.group && o.group !== group) { group = o.group; items.push(<ListSubheader key={`g-${o.group}`}>{o.group}</ListSubheader>); }
    const label = renderOption ? renderOption({ option: o, checked: o.value === value }) : o.label;
    items.push(<MenuItem key={o.value} value={o.value} disabled={o.disabled} sx={{ whiteSpace: 'normal' }}>{optionRow(label, o.value === value, o.description)}</MenuItem>);
  }
  const shown = list.find((o) => o.value === value);
  return (
    <TextField size="small" select name={name} disabled={disabled} value={value ?? ''} {...(f as P)}
      onChange={(e: P) => { const v = e.target.value; onChange?.(v === '' ? null : v, list.find((o) => o.value === v)); }}
      slotProps={{
        ...f.slotProps,
        select: {
          displayEmpty: !!placeholder,
          renderValue: () => (shown ? <Box component="span" title={typeof shown.label === 'string' ? shown.label : undefined}
            sx={typeof shown.label === 'string' ? CLOSED : { ...CLOSED, display: 'flex', alignItems: 'center', gap: 1 }}>{shown.label}</Box>
            : <span className="placeholder">{placeholder ?? ''}</span>),
          MenuProps: { slotProps: { paper: { sx: { maxHeight: 360, mt: 0.5 } } } },
        },
      }}
      {...pass(rest)}>
      {clearable && <MenuItem value="">{optionRow('None', !value)}</MenuItem>}
      {items}
    </TextField>
  );
}
export type SelectProps = P;

// The closed control's value: one line, cut with an ellipsis before the chevron
const CLOSED = { flex: 1, minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } as const;

// A list row: the label, a muted detail line under it if there is one, and a check at the end on the chosen one
function optionRow(label: ReactNode, on: boolean, detail?: ReactNode) {
  return (
    <>
      <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {detail ? <Box component="span" sx={{ minWidth: 0 }}>{label}<Box component="span" sx={{ display: 'block', fontSize: 12, color: 'text.secondary' }}>{detail}</Box></Box> : label}
      </Box>
      <Box component="span" aria-hidden="true" sx={{ display: 'inline-flex', width: 16, color: 'primary.main', visibility: on ? 'visible' : 'hidden' }}><Check size={16} /></Box>
    </>
  );
}

function Picker({ multiple, free, data, value, onChange, placeholder, renderOption, limit, nothingFoundMessage, filter, ...props }: P) {
  const { rest, slotProps: _sp, ...f } = field(props);
  const [typed, setTyped] = useState('');
  const list = options(data);
  const label = (v: string) => { const o = list.find((x) => x.value === v); return typeof o?.label === 'string' ? o.label : v; };
  const chips = free && multiple;  // a chips input: Enter or a comma adds what is typed, Backspace removes the last
  const add = (text: string) => {
    const tags = text.split(',').map((t) => t.trim()).filter(Boolean).filter((t) => !(value ?? []).includes(t));
    if (tags.length) onChange?.([...(value ?? []), ...tags]);
    setTyped('');
  };
  return (
    <MuiAutocomplete multiple={multiple} freeSolo={free} options={list.map((o) => o.value)} getOptionLabel={(v: string) => label(v)} className={f.className}
      value={multiple ? value ?? [] : value ?? ''} disabled={rest.disabled} disableCloseOnSelect={multiple} handleHomeEndKeys
      inputValue={!multiple && free ? value ?? '' : chips ? typed : undefined}
      onInputChange={!multiple && free ? (_: unknown, v: string) => onChange?.(v) : chips ? (_: unknown, v: string, why: string) => {
        if (why === 'reset') return;
        if (v.includes(',')) add(v); else setTyped(v);
      } : undefined}
      onBlur={chips ? () => { if (typed.trim()) add(typed); } : undefined}
      onChange={(_: unknown, v: unknown) => { if (multiple) { onChange?.(v); setTyped(''); } else if (!free) onChange?.(v ?? null); }}
      renderValue={multiple ? (tags: string | string[], getItemProps: Fn) => (tags as string[]).map((t, i) => {
        const { key, ...tag } = getItemProps({ index: i });
        return <MuiChip key={key} size="small" label={label(t)} {...tag} />;
      }) : undefined}
      filterOptions={(opts: string[], st: P) => (filter
        ? (filter({ options: list.filter((o) => opts.includes(o.value)), search: String(st.inputValue) }) as Option[]).map((o) => o.value)
        : opts.filter((o) => label(o).toLowerCase().includes(String(st.inputValue).toLowerCase()))).slice(0, limit ?? 200)}
      noOptionsText={nothingFoundMessage ?? 'Nothing found'} sx={f.sx}
      renderOption={(p: P, o: string, st: P) => {
        const { key, ...li } = p;
        return <li key={key} {...li}>{optionRow(renderOption ? renderOption({ option: { value: o, label: label(o) } }) : label(o), !!st.selected)}</li>;
      }}
      renderInput={(params: P) => (
        <TextField {...params} size="small" label={f.label} labelPlacement={f.labelPlacement} required={f.required} error={f.error} helperText={f.helperText}
          placeholder={multiple && (value ?? []).length ? undefined : placeholder} slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps?.htmlInput, ...params.inputProps, 'aria-label': rest['aria-label'] ?? params.slotProps?.htmlInput?.['aria-label'] } }} />
      )} />
  );
}
export function MultiSelect(props: P) { return <Picker multiple {...props} />; }
export function TagsInput({ onChange, ...props }: P) {
  // A typed tag is kept on Enter, a comma or leaving the field
  return <Picker multiple free onChange={(v: unknown) => onChange?.((v as string[]).map((t) => t.trim()).filter(Boolean))} {...props} />;
}
export function Autocomplete(props: P) { return <Picker free {...props} />; }

const CheckGroup = createContext<{ value: string[]; toggle: (v: string) => void } | null>(null);
export function Checkbox({ label, description, checked, onChange, value, disabled, error, indeterminate, size: _s, color: _c, sx: more, ...props }: P) {
  const group = useContext(CheckGroup);
  const [sx, rest] = split(props);
  const on = group ? group.value.includes(value) : !!checked;
  const box = (
    <MuiCheckbox size="small" checked={on} indeterminate={indeterminate} disabled={disabled} value={value}
      onChange={(e: P) => (group ? group.toggle(value) : onChange?.(e))} slotProps={{ input: { 'aria-label': rest['aria-label'] } as P }}
      sx={label ? undefined : merge(sx, more)} tabIndex={rest.tabIndex} />
  );
  if (!label) return box;
  return (
    <Box sx={merge(sx, more)} style={rest.style}>
      <FormControlLabel control={box} label={label} disabled={disabled} sx={{ mr: 0, alignItems: description ? 'flex-start' : 'center', '& .MuiCheckbox-root': description ? { pt: 0.5 } : {} }} />
      {description && <FormHelperText sx={{ ml: 4, mt: -0.5 }}>{description}</FormHelperText>}
      {typeof error === 'string' && <FormHelperText error sx={{ ml: 4 }}>{error}</FormHelperText>}
    </Box>
  );
}
Checkbox.Group = function CheckboxGroup({ label, description, error, value = [], onChange, children, ...rest }: P) {
  const toggle = (v: string) => onChange?.(value.includes(v) ? value.filter((x: string) => x !== v) : [...value, v]);
  return (
    <CheckGroup.Provider value={{ value, toggle }}>
      <Box role="group" aria-label={rest['aria-label'] ?? (typeof label === 'string' ? label : undefined)}>
        {label && <FormLabel component="div" sx={{ fontWeight: 500, mb: 0.5, color: 'text.primary' }}>{label}</FormLabel>}
        {description && <FormHelperText sx={{ mt: 0, mb: 1 }}>{description}</FormHelperText>}
        <FormGroup>{children}</FormGroup>
        {typeof error === 'string' && <FormHelperText error>{error}</FormHelperText>}
      </Box>
    </CheckGroup.Provider>
  );
};

export function Switch({ label, description, checked, onChange, disabled, size: _s, color: _c, sx: more, ...props }: P) {
  const [sx, rest] = split(props);
  const control = <MuiSwitch checked={!!checked} disabled={disabled} onChange={(e: P) => onChange?.(e)} slotProps={{ input: { 'aria-label': rest['aria-label'] } as P }} />;
  if (!label) return <Box sx={merge(sx, more)} component="span">{control}</Box>;
  return (
    <Box sx={merge(sx, more)}>
      <FormControlLabel control={control} label={label} disabled={disabled} sx={{ mr: 0, ml: -1 }} />
      {description && <FormHelperText sx={{ mt: -0.5, ml: 5.5 }}>{description}</FormHelperText>}
    </Box>
  );
}

/**
 * A form's actions, right under it: the buttons, and when the main one is off a muted line saying what is missing.
 * The line is tied to the buttons with aria-describedby.
 */
export function FormActions({ children, hint: why, align = 'flex-start' }: P) {
  const id = useId();
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, justifyContent: align }} aria-describedby={why ? id : undefined}>
      {children}
      {why && <Typography id={id} component="span" sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{why}</Typography>}
    </Box>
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
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 1.5 }}>
      {(dirty || why) && <Typography component="span" role="status" sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{why ?? 'Unsaved changes'}</Typography>}
      <Button variant="default" disabled={!on || saving} onClick={onDiscard}>{discardLabel}</Button>
      <Button loading={saving} disabled={!on || !ready} disabledReason={on && !ready ? why : undefined} onClick={onSave}>{saveLabel}</Button>
    </Box>
  );
}

const ChipGroupCtx = createContext<{ value: string | string[]; toggle: (v: string) => void } | null>(null);
export function Chip({ value, checked, onChange, children, size: _s, variant: _v, color: _c, className }: P) {
  const group = useContext(ChipGroupCtx);
  const on = group ? (Array.isArray(group.value) ? group.value.includes(value) : group.value === value) : !!checked;
  return (
    <MuiChip className={className} size="small" label={children} clickable aria-pressed={on} color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'}
      onClick={() => (group ? group.toggle(value) : onChange?.(!on))} />
  );
}
Chip.Group = function ChipGroup({ value, onChange, multiple, children }: P) {
  const toggle = (v: string) => {
    if (multiple) onChange?.((value as string[]).includes(v) ? (value as string[]).filter((x) => x !== v) : [...value, v]);
    else onChange?.(v);
  };
  return <ChipGroupCtx.Provider value={{ value, toggle }}><Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>{children}</Box></ChipGroupCtx.Provider>;
};

export function SegmentedControl({ data, value, onChange, size: _s, fullWidth, ...rest }: P) {
  const list = options(data);
  return (
    <ToggleButtonGroup exclusive size="small" value={value} onChange={(_: unknown, v: string | null) => v && onChange?.(v)} fullWidth={fullWidth}
      aria-label={rest['aria-label']} className="segmented">
      {list.map((o) => <ToggleButton key={o.value} value={o.value} disabled={o.disabled} sx={{ textTransform: 'none', px: 1.75 }}>{o.label}</ToggleButton>)}
    </ToggleButtonGroup>
  );
}

// Tabs: a tab strip over a divider, scrolling sideways when it does not fit
const TabsCtx = createContext<{ value: string | null; set: (v: string) => void; id: string }>({ value: null, set: () => undefined, id: '' });
export function Tabs({ value, defaultValue, onChange, children, id, className, ...rest }: P) {
  const [own, setOwn] = useState(defaultValue ?? null);
  const auto = useId();
  const current = value !== undefined ? value : own;
  const set = (v: string) => { if (value === undefined) setOwn(v); onChange?.(v); };
  return <TabsCtx.Provider value={{ value: current, set, id: id ?? auto }}><Box className={className} aria-label={rest['aria-label']}>{children}</Box></TabsCtx.Provider>;
}
Tabs.List = function TabsList({ children, grow, className }: P) {
  const ctx = useContext(TabsCtx);
  const values = Children.toArray(children).filter(isValidElement).map((c) => (c as ReactElement<P>).props.value);
  return (
    <Box sx={{ borderBottom: className?.includes('ways') ? 0 : 1, borderColor: 'divider' }} className={className}>
      <MuiTabs value={values.includes(ctx.value) ? ctx.value : false} onChange={(_: unknown, v: string) => ctx.set(v)} variant={grow ? 'fullWidth' : 'scrollable'}
        scrollButtons="auto" allowScrollButtonsMobile>
        {children}
      </MuiTabs>
    </Box>
  );
};
Tabs.Tab = function TabsTab({ value, children, leftSection, rightSection: _rs, className, ...rest }: P) {
  const ctx = useContext(TabsCtx);
  return <Tab value={value} label={children} icon={leftSection} iconPosition="start" className={className} id={`${ctx.id}-tab-${value}`} {...rest} />;
};
Tabs.Panel = function TabsPanel({ value, children, pt, sx: more }: P) {
  const ctx = useContext(TabsCtx);
  if (ctx.value !== value) return null;
  return <Box role="tabpanel" aria-labelledby={`${ctx.id}-tab-${value}`} sx={merge({ pt: px(pt) }, more)}>{children}</Box>;
};

// Menus and popovers: a target that opens a surface under it
const MenuCtx = createContext<{ open: boolean; anchor: HTMLElement | null; setAnchor: (e: HTMLElement | null) => void; width?: number | string; position?: string }>({
  open: false, anchor: null, setAnchor: () => undefined,
});
const origin = (position = 'bottom-end') => {
  const [side, align = 'center'] = position.split('-');
  const h = align === 'end' ? 'right' : align === 'start' ? 'left' : 'center';
  return side === 'top'
    ? { anchorOrigin: { vertical: 'top', horizontal: h }, transformOrigin: { vertical: 'bottom', horizontal: h } }
    : { anchorOrigin: { vertical: 'bottom', horizontal: h }, transformOrigin: { vertical: 'top', horizontal: h } };
};
export function Menu({ children, width, position, opened, onChange }: P) {
  const [anchor, setAnchorState] = useState<HTMLElement | null>(null);
  const setAnchor = (e: HTMLElement | null) => { setAnchorState(e); onChange?.(!!e); };
  return <MenuCtx.Provider value={{ open: opened ?? !!anchor, anchor, setAnchor, width, position }}>{children}</MenuCtx.Provider>;
}
Menu.Target = function MenuTarget({ children }: P) {
  const ctx = useContext(MenuCtx);
  const child = children as ReactElement<P>;
  return cloneElement(child, {
    'aria-haspopup': 'menu', 'aria-expanded': ctx.open,
    onClick: (e: P) => { child.props.onClick?.(e); ctx.setAnchor(ctx.open ? null : e.currentTarget); },
  });
};
const MenuClose = createContext<() => void>(() => undefined);
Menu.Dropdown = function MenuDropdown({ children, ref }: P) {
  const ctx = useContext(MenuCtx);
  const close = () => ctx.setAnchor(null);
  return (
    <MuiMenu ref={ref} open={ctx.open && !!ctx.anchor} anchorEl={ctx.anchor} onClose={close} {...(origin(ctx.position) as P)}
      slotProps={{ paper: { sx: { width: size(ctx.width) as string, maxWidth: 'calc(100vw - 32px)' } } }}>
      <MenuClose.Provider value={close}>{children}</MenuClose.Provider>
    </MuiMenu>
  );
};
Menu.Item = function MenuItemKit({ children, leftSection, rightSection, onClick, component, closeMenuOnClick = true, color: c, size: _s, ...rest }: P) {
  const close = useContext(MenuClose);
  return (
    <MenuItem component={component ?? 'li'} onClick={(e: P) => { onClick?.(e); if (closeMenuOnClick) close(); }}
      sx={{ gap: 1.5, minHeight: 40, color: c === 'red' ? 'error.main' : undefined, fontSize: '0.875rem' }} {...rest}>
      {leftSection && <Box component="span" sx={{ display: 'inline-flex', color: c === 'red' ? 'error.main' : 'text.secondary' }}>{leftSection}</Box>}
      <Box component="span" sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
      {rightSection}
    </MenuItem>
  );
};
Menu.Divider = function MenuDivider() { return <Divider />; };
Menu.Label = function MenuLabel({ children }: P) { return <ListSubheader sx={{ lineHeight: '32px', background: 'transparent' }}>{children}</ListSubheader>; };

const PopCtx = createContext<{ open: boolean; anchor: HTMLElement | null; setAnchor: (e: HTMLElement | null) => void; setOpen: (o: boolean) => void;
  controlled: boolean; width?: unknown; position?: string; offset?: number }>({
  open: false, anchor: null, setAnchor: () => undefined, setOpen: () => undefined, controlled: false,
});
export function Popover({ children, opened, onChange, width, position = 'bottom', offset = 8 }: P) {
  const [own, setOwn] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = opened ?? own;
  const setOpen = (o: boolean) => { if (opened === undefined) setOwn(o); onChange?.(o); };
  return <PopCtx.Provider value={{ open, anchor, setAnchor, setOpen, controlled: opened !== undefined, width, position, offset }}>{children}</PopCtx.Provider>;
}
// The target is wrapped, so the surface always has an element to hang from
Popover.Target = function PopoverTarget({ children }: P) {
  const ctx = useContext(PopCtx);
  return (
    <Box component="span" ref={ctx.setAnchor} sx={{ display: 'inline-flex' }} onClick={ctx.controlled ? undefined : () => ctx.setOpen(!ctx.open)}>
      {children}
    </Box>
  );
};
Popover.Dropdown = function PopoverDropdown({ children, p, ...rest }: P) {
  const ctx = useContext(PopCtx);
  const o = origin(ctx.position) as P;
  return (
    <MuiPopover open={ctx.open && !!ctx.anchor} anchorEl={ctx.anchor} onClose={() => ctx.setOpen(false)} {...o} marginThreshold={12}
      slotProps={{ paper: { sx: { width: size(ctx.width) as string, maxWidth: 'calc(100vw - 24px)', p: px(p ?? 'sm'), mt: o.anchorOrigin.vertical === 'bottom' ? `${ctx.offset}px` : undefined },
        role: rest.role, 'aria-label': rest['aria-label'] } as P }}>
      {children}
    </MuiPopover>
  );
};

// Dialogs and drawers
export function Modal({ opened, onClose, title, children, size: s = 'md', fullScreen, withCloseButton = true, closeOnClickOutside = true, closeOnEscape = true, ...rest }: P) {
  const phone = useMuiMediaQuery((t: P) => t.breakpoints.down('sm'));
  const maxWidth = ({ xs: 'xs', sm: 'xs', md: 'sm', lg: 'md', xl: 'lg' } as P)[s] ?? 'sm';
  return (
    <Dialog open={!!opened} onClose={(_: unknown, why: string) => { if (why === 'backdropClick' && !closeOnClickOutside) return; if (why === 'escapeKeyDown' && !closeOnEscape) return; onClose?.(); }}
      fullWidth maxWidth={maxWidth} fullScreen={fullScreen || phone} aria-labelledby={title ? 'kit-dialog-title' : undefined} {...rest}>
      {(title || withCloseButton) && (
        <DialogTitle id="kit-dialog-title" component="div" sx={{ display: 'flex', alignItems: 'center', gap: 2, pr: 1.5 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>{title}</Box>
          {withCloseButton && <IconButton aria-label="Close" onClick={onClose} size="small"><X size={18} /></IconButton>}
        </DialogTitle>
      )}
      <DialogContent>{children}</DialogContent>
    </Dialog>
  );
}

export function Drawer({ opened, onClose, position = 'right', size: s = 'md', title, withCloseButton = true, children, classNames }: P) {
  const width = typeof s === 'string' && s in ({ xs: 1, sm: 1, md: 1, lg: 1, xl: 1 } as P) ? ({ xs: 320, sm: 380, md: 440, lg: 620, xl: 780 } as P)[s] : s;
  return (
    <MuiDrawer open={!!opened} onClose={onClose} anchor={position} slotProps={{ paper: { className: classNames?.content, sx: { width: `min(${typeof width === 'number' ? `${width}px` : width}, 100vw)` } } }}>
      {(title || withCloseButton) && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, px: 3, minHeight: 64, borderBottom: 1, borderColor: 'divider' }}>
          <Box sx={{ flex: 1, minWidth: 0, fontWeight: 500, fontSize: '1.125rem' }}>{title}</Box>
          {withCloseButton && <IconButton aria-label="Close" onClick={onClose}><X size={18} /></IconButton>}
        </Box>
      )}
      <Box className={classNames?.body} sx={{ p: 3, overflowY: 'auto', flex: 1 }}>{children}</Box>
    </MuiDrawer>
  );
}

// Accordion
export function Accordion({ children }: P) {
  return <Box className="kit-accordion">{children}</Box>;
}
Accordion.Item = function AccordionItem({ children }: P) {
  return <MuiAccordion variant="outlined" disableGutters sx={{ '&:not(:last-child)': { mb: 1 }, borderRadius: 1, '&::before': { display: 'none' } }}>{children}</MuiAccordion>;
};
Accordion.Control = function AccordionControl({ children }: P) { return <AccordionSummary expandIcon={<ChevronDown size={16} />}>{children}</AccordionSummary>; };
Accordion.Panel = function AccordionPanel({ children }: P) { return <AccordionDetails>{children}</AccordionDetails>; };

export function useMediaQuery(query: string) { return useMuiMediaQuery(query, { noSsr: true }); }
