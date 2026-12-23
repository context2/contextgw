// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Draws one flow step with the console's own components; rich text is read as parts and never set as HTML.
import {
  Anchor, Button, Checkbox, PasswordInput, PinInput, Select, SimpleGrid, Stack, Text, TextInput, Title,
} from '@mantine/core';
import { Fragment, type ReactNode } from 'react';
import {
  type FlowComponent, type FlowInput, type FlowResponse, type Step, type Translations,
  INPUT_TYPES, derived, flatten, parseRich, resolve,
} from './logic';

export interface Hints {
  right?: string[];  // component ids set to the right, such as the forgot-password link under the password
  pairs?: [string, string][];  // two inputs side by side, such as first and last name
  descriptions?: Record<string, string>;  // a line under an input, such as the password rule
  labels?: Record<string, string>;  // our own words for an input
  subline?: string;  // a line under the step's heading, such as the product signed in to
}

interface Props {
  step: FlowResponse;
  kind: Step;
  values: Record<string, string>;
  errors: Record<string, string>;
  busy: string | null;
  translations: Translations;
  meta: Record<string, unknown>;
  hints?: Hints;
  onChange: (identifier: string, value: string) => void;
  onAction: (ref: string) => void;
  extra?: ReactNode;  // fields of the screen's own, drawn before the primary button
}

const AUTOCOMPLETE: Record<string, string> = {
  username: 'username', email: 'email', given_name: 'given-name', family_name: 'family-name', mobile_number: 'tel',
};

const human = (id: string) => id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

// The step's components, or for a step sent without them, one field per input and one button per action
function componentsOf(step: FlowResponse): FlowComponent[] {
  const given = step.data?.meta?.components;
  if (given?.length) return given;
  const inputs: FlowComponent[] = (step.data?.inputs ?? []).filter((i) => !derived(i, step))
    .map((i) => ({ id: i.ref, ref: i.identifier, type: i.type, required: i.required, label: human(i.identifier) }));
  const actions: FlowComponent[] = (step.data?.actions ?? [])
    .map((a, n) => ({ id: a.ref, type: 'ACTION', variant: n === 0 ? 'PRIMARY' : 'SECONDARY', label: 'Continue' }));
  return [{ id: 'block', type: 'BLOCK', components: [...inputs, ...actions] }];
}

// The button that Enter presses: the first primary action of the step
export function primaryOf(step: FlowResponse): string | null {
  const found = flatten(componentsOf(step)).find((c) => c.type === 'ACTION' && c.variant === 'PRIMARY');
  return found?.id ?? step.data?.actions?.[0]?.ref ?? null;
}

export function FlowRenderer(p: Props) {
  const t = (s?: string) => resolve(s, p.translations, p.meta);
  const inputOf = (identifier?: string): FlowInput | undefined =>
    p.step.data?.inputs?.find((i) => i.identifier === identifier);
  const shown = (c: FlowComponent) => {
    const input = inputOf(c.ref);
    return INPUT_TYPES.includes(c.type) && !!input && !derived(input, p.step);
  };
  const components = componentsOf(p.step);
  const firstField = flatten(components).find(shown)?.ref;
  const right = (c: FlowComponent) => !!p.hints?.right?.includes(c.id ?? '');

  const field = (c: FlowComponent) => {
    if (!shown(c)) return null;
    const id = c.ref ?? '';
    const input = inputOf(id)!;
    const key = c.id ?? id;
    const first = id === firstField;
    const common = {
      label: p.hints?.labels?.[id] ?? (t(c.label) || human(id)), placeholder: t(c.placeholder) || undefined,
      required: input.required ?? c.required, error: p.errors[id] || undefined, disabled: !!p.busy,
      description: p.hints?.descriptions?.[id], 'data-autofocus': first || undefined, autoFocus: first,
    };
    const set = (v: string) => p.onChange(id, v);
    const value = p.values[id] ?? '';
    switch (c.type) {
      case 'PASSWORD_INPUT':
        return (
          <PasswordInput key={key} {...common} value={value} onChange={(e) => set(e.currentTarget.value)}
            autoComplete={p.kind === 'signup' || p.kind === 'new-password' ? 'new-password' : 'current-password'} />
        );
      case 'SELECT':
        return (
          <Select key={key} {...common} value={value || null} onChange={(v) => set(v ?? '')} allowDeselect={false}
            data={(input.options ?? []).map((o) => ({ value: o, label: o }))} />
        );
      case 'CHECKBOX':
        return (
          <Checkbox key={key} label={common.label} error={common.error} disabled={common.disabled}
            checked={value === 'true'} onChange={(e) => set(String(e.currentTarget.checked))} />
        );
      case 'OTP_INPUT':
        return (
          <Stack key={key} gap={6}>
            <Text size="sm" fw={500} id={`${id}-label`}>{common.label}</Text>
            <PinInput length={6} type="number" oneTimeCode value={value} onChange={set} disabled={common.disabled}
              error={!!common.error} aria-labelledby={`${id}-label`} autoFocus={first} />
            {common.error && <Text size="xs" c="red" role="alert">{common.error}</Text>}
          </Stack>
        );
      default:
        return (
          <TextInput key={key} {...common} value={value} onChange={(e) => set(e.currentTarget.value)}
            type={c.type === 'EMAIL_INPUT' ? 'email' : c.type === 'PHONE_INPUT' ? 'tel' : 'text'}
            autoComplete={AUTOCOMPLETE[id] ?? 'off'} spellCheck={false}
            autoCapitalize={id === 'given_name' || id === 'family_name' ? 'words' : 'none'} />
        );
    }
  };

  const rich = (c: FlowComponent) => (
    <Text key={c.id} size="sm" c="dimmed" ta={right(c) ? 'right' : 'center'} mt={right(c) ? -6 : 0}>
      {parseRich(t(c.label)).map((part, n) => {
        if (part.kind === 'action') {
          return (
            <Anchor key={n} component="button" type="button" size="sm" fw={500} disabled={!!p.busy}
              onClick={() => p.onAction(part.ref)}>{part.text}</Anchor>
          );
        }
        if (part.kind === 'link') {
          return (
            <Anchor key={n} href={part.href} target="_blank" rel="noopener noreferrer" inherit>{part.text}</Anchor>
          );
        }
        return <Fragment key={n}>{part.text}</Fragment>;
      })}
    </Text>
  );

  const one = (c: FlowComponent): ReactNode => {
    if (INPUT_TYPES.includes(c.type)) return field(c);
    switch (c.type) {
      case 'TEXT':
        if (c.variant !== 'HEADING_1') return <Text key={c.id} size="sm" c="dimmed">{t(c.label)}</Text>;
        return (
          <div key={c.id}>
            <Title order={1} fz={24} fw={600} lts={-0.3}>{t(c.label)}</Title>
            {p.hints?.subline && <Text size="sm" c="dimmed" mt={4}>{p.hints.subline}</Text>}
          </div>
        );
      case 'RICH_TEXT':
        return rich(c);
      case 'ACTION': {
        const primary = c.variant === 'PRIMARY';
        return (
          <Fragment key={c.id}>
            {primary && p.extra}
            <Button type={primary ? 'submit' : 'button'} variant={primary ? 'filled' : 'default'} fullWidth
              loading={p.busy === c.id} disabled={!!p.busy && p.busy !== c.id}
              onClick={primary ? undefined : () => p.onAction(c.id ?? '')}>
              {t(c.label) || 'Continue'}
            </Button>
          </Fragment>
        );
      }
      case 'BLOCK':
        return <Stack key={c.id} gap="sm">{group(c.components ?? [])}</Stack>;
      default:
        return null;  // the image: the page's own logo stands in for it
    }
  };

  // Two named inputs side by side, one column on a phone
  const group = (list: FlowComponent[]): ReactNode[] => {
    const out: ReactNode[] = [];
    for (let n = 0; n < list.length; n++) {
      const pair = p.hints?.pairs?.find(([a, b]) => list[n].ref === a && list[n + 1]?.ref === b);
      if (!pair) { out.push(one(list[n])); continue; }
      out.push(
        <SimpleGrid key={pair.join('+')} cols={{ base: 1, xs: 2 }} spacing="sm">
          {one(list[n])}{one(list[n + 1])}
        </SimpleGrid>,
      );
      n++;
    }
    return out;
  };
  return <Stack gap="md">{group(components)}</Stack>;
}
