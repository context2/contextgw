// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// What the sign-in screens decide from a flow step, with no React and no network, so it runs under node --test.

export interface FlowInput {
  ref?: string; identifier: string; type: string; required?: boolean; options?: string[]; defaultValue?: string;
}
export interface FlowAction { ref: string; nextNode?: string; type?: string }
export interface I18nMessage { key?: string; defaultValue?: string; params?: Record<string, string> }
export interface FlowError { code?: string; message?: I18nMessage; description?: I18nMessage; errorAssertion?: string }
export interface FlowComponent {
  id?: string; ref?: string; type: string; variant?: string; label?: string; placeholder?: string; required?: boolean;
  align?: string; category?: string; eventType?: string; options?: unknown[]; components?: FlowComponent[];
  action?: { ref?: string };
}
export interface FlowSession { flowIdentifier: string; sessionHandle: string; expiresIn?: number }
export interface FlowResponse {
  executionId?: string; flowStatus?: 'INCOMPLETE' | 'COMPLETE' | 'ERROR'; challengeToken?: string; type?: string;
  assertion?: string; errorAssertion?: string; error?: FlowError; sessionData?: FlowSession[];
  data?: {
    inputs?: FlowInput[]; actions?: FlowAction[]; redirectURL?: string; additionalData?: Record<string, string>;
    meta?: { components?: FlowComponent[] }; fieldErrors?: { identifier: string; message: string }[];
  };
  code?: string; message?: I18nMessage; description?: I18nMessage;
}
export type Translations = Record<string, Record<string, string>>;
export interface AppMeta {
  id?: string; name?: string; url?: string; logoUrl?: string; tosUri?: string; policyUri?: string;
}

// The component types this renderer draws; anything else goes to the stock sign-in page
export const INPUT_TYPES = [
  'TEXT_INPUT', 'EMAIL_INPUT', 'PASSWORD_INPUT', 'PHONE_INPUT', 'SELECT', 'CHECKBOX', 'OTP_INPUT',
];
export const KNOWN_TYPES = [...INPUT_TYPES, 'TEXT', 'ACTION', 'RICH_TEXT', 'IMAGE', 'BLOCK'];

const TEMPLATE = /\{\{\s*(t|i18n|meta)\(\s*([^)]*?)\s*\)\s*\}\}/g;

// Resolves {{ t(ns:key) }}, {{i18n(ns:key)}} and {{ meta(application.name) }}; an unknown key leaves nothing behind
export function resolve(text: string | undefined, translations: Translations = {}, meta: Record<string, unknown> = {}) {
  if (!text) return '';
  return text.replace(TEMPLATE, (_, kind: string, arg: string) => {
    if (kind === 'meta') {
      const dig = (at: unknown, key: string) =>
        (at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined);
      const found = arg.split('.').reduce<unknown>(dig, meta);
      return typeof found === 'string' ? found : '';
    }
    const cut = arg.indexOf(':');
    const [ns, key] = cut < 0 ? ['', arg] : [arg.slice(0, cut), arg.slice(cut + 1)];
    return translations[ns]?.[key] ?? FRIENDLY[`${ns}:${key}`] ?? '';
  }).trim();
}

// Words for the keys ThunderID sends on its own, so a message never reads as a raw key
const FRIENDLY: Record<string, string> = {
  'validation:email.invalid': 'Enter a valid email address.',
  'validation:password.minLength.invalid': 'Use at least 8 characters.',
  'validation:password.maxLength.invalid': 'Use at most 128 characters.',
  'validation:validation.pattern.invalid': 'This value is not valid.',
  'validation:validation.minLength.invalid': 'This value is too short.',
  'validation:validation.maxLength.invalid': 'This value is too long.',
};

export type RichPart =
  | { kind: 'text'; text: string }
  | { kind: 'action'; ref: string; text: string }
  | { kind: 'link'; href: string; text: string };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (_, e: string) => ENTITIES[e]);
const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? decode(m[1] ?? m[2] ?? '') : null;
};

// A flow's rich text read as text, action links and https links only; other tags are dropped, never set as HTML
export function parseRich(html: string | undefined): RichPart[] {
  const out: RichPart[] = [];
  let link: { ref?: string; href?: string; text: string } | null = null;
  const push = (text: string) => {
    if (!text) return;
    if (link) { link.text += text; return; }
    const last = out[out.length - 1];
    if (last?.kind === 'text') last.text += text; else out.push({ kind: 'text', text });
  };
  for (const piece of (html ?? '').split(/(<[^>]*>)/)) {
    if (!piece.startsWith('<')) { push(decode(piece)); continue; }
    if (/^<a[\s>]/i.test(piece)) {
      const ref = attr(piece, 'data-action-ref');
      const href = attr(piece, 'href');
      link = { ref: ref ?? undefined, href: href && /^https:\/\//i.test(href) ? href : undefined, text: '' };
    } else if (/^<\/a\s*>/i.test(piece) && link) {
      const done: { ref?: string; href?: string; text: string } = link;
      link = null;
      if (done.ref) out.push({ kind: 'action', ref: done.ref, text: done.text });
      else if (done.href) out.push({ kind: 'link', href: done.href, text: done.text });
      else push(done.text);
    } else if (/^<br\s*\/?>/i.test(piece)) push(' ');
  }
  if (link) push(link.text);
  return out.map((p) => ({ ...p, text: p.text.replace(/\s+/g, ' ') }))
    .filter((p) => p.kind !== 'text' || p.text.trim());
}

// Every component in a step, nested blocks included, in reading order
export function flatten(components: FlowComponent[] = []): FlowComponent[] {
  return components.flatMap((c) => (c.type === 'BLOCK' ? [c, ...flatten(c.components)] : [c]));
}

// True when a step holds something this renderer does not draw, so the stock page must take over
export function needsHandoff(r: FlowResponse): boolean {
  if (r.type && r.type !== 'VIEW' && r.type !== 'REDIRECTION') return true;
  const components = flatten(r.data?.meta?.components);
  if (components.some((c) => !KNOWN_TYPES.includes(c.type))) return true;
  const drawn = new Set(components.filter((c) => INPUT_TYPES.includes(c.type)).map((c) => c.ref));
  // an input with no component is only filled in for the person when it is a username we can take from the email
  const hidden = (i: FlowInput) => components.length > 0 && !drawn.has(i.identifier) && !derived(i, r);
  return (r.data?.inputs ?? []).some((i) => !INPUT_TYPES.includes(i.type) || hidden(i));
}

// The sign-up step asks for a username it does not show: it is the email
export function derived(input: FlowInput, r: FlowResponse): boolean {
  return input.identifier === 'username' && (r.data?.inputs ?? []).some((i) => i.identifier === 'email');
}

export type Step = 'signin' | 'signup' | 'recovery' | 'new-password' | 'message' | 'other';

// Which screen a step is, from what it asks for, so each gets its own heading and links
export function stepOf(r: FlowResponse): Step {
  const ids = new Set((r.data?.inputs ?? []).map((i) => i.identifier));
  const actions = new Set((r.data?.actions ?? []).map((a) => a.ref));
  if (ids.size === 0 && actions.size === 0) return 'message';
  if (ids.has('given_name') || ids.has('family_name') || (ids.has('email') && ids.has('password'))) return 'signup';
  if (ids.has('username') && ids.has('password')) return 'signin';
  if (ids.size === 1 && ids.has('password')) return 'new-password';
  if (ids.size === 1 && (ids.has('username') || ids.has('email'))) return 'recovery';
  return 'other';
}

const said = (m?: I18nMessage, translations: Translations = {}) => {
  if (!m) return '';
  const cut = (m.key ?? '').indexOf(':');
  const known = cut > 0 ? translations[m.key!.slice(0, cut)]?.[m.key!.slice(cut + 1)] : undefined;
  const text = known ?? m.defaultValue ?? '';
  return Object.entries(m.params ?? {}).reduce((s, [k, v]) => s.replaceAll(`{{param(${k})}}`, v), text).trim();
};

// One sentence for a flow error: our words for the common ones, ThunderID's own for the rest (a lockout, say)
export function errorText(e: FlowError | undefined, step: Step, translations: Translations = {}): string {
  if (!e) return '';
  const key = `${e.message?.key ?? ''} ${e.code ?? ''}`.toLowerCase();
  const attribute = e.message?.params?.attribute;
  const taken = key.includes('not_unique') || key.includes('already_exists');
  if (attribute === 'email' || attribute === 'username' || taken) {
    return 'That email has an account. Sign in instead.';
  }
  const wrong = key.includes('invalid_credentials') || key.includes('user_not_found');
  if (wrong || (step === 'signin' && key.includes('authentication_failed'))) {
    return 'Email or password is wrong.';
  }
  if (e.code === 'FES-1004' || key.includes('expired')) return 'This page expired. Start again.';
  return said(e.message, translations) || said(e.description, translations) || 'Something went wrong. Try again.';
}

// The address on the stock sign-in page for the same step, query and all
export function handoffUrl(identity: string, path: string, search: string): string {
  const route = path.replace(/\/+$/, '').replace(/^\/gate/, '') || '/signin';
  return `${identity.replace(/\/$/, '')}/gate${route}${search}`;
}

// The product a sign-in is for, from the application's name; never anything about the provider behind it
export function productOf(app?: AppMeta): string {
  return /control/i.test(app?.name ?? '') ? 'Context Gateway Control' : 'Context Gateway';
}

// What the form sends: what the person typed, plus a username taken from the email when the step hides it
export function inputsFor(r: FlowResponse, values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of r.data?.inputs ?? []) {
    if (derived(i, r) && !values[i.identifier]) out[i.identifier] = (values.email ?? '').trim();
    else if (values[i.identifier] !== undefined) {
      const v = values[i.identifier];
      out[i.identifier] = i.type === 'PASSWORD_INPUT' ? v : v.trim();
    }
  }
  return out;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// The checks the browser can make before asking: required fields, an email's shape and the password length rule
export function validate(r: FlowResponse, values: Record<string, string>, labels: Record<string, string> = {}) {
  const errors: Record<string, string> = {};
  for (const i of r.data?.inputs ?? []) {
    if (derived(i, r)) continue;
    const v = (values[i.identifier] ?? '').trim();
    const name = labels[i.identifier] || 'This field';
    if (i.required && !v) errors[i.identifier] = `${name} is required.`;
    else if (v && i.type === 'EMAIL_INPUT' && !EMAIL.test(v)) errors[i.identifier] = 'Enter a valid email address.';
  }
  return errors;
}
