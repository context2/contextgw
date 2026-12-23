// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// What the sign-in pages decide from a flow step; run with: node --test src/gate/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  derived, errorText, handoffUrl, inputsFor, needsHandoff, parseRich, productOf, resolve, stepOf, validate,
} from './logic.ts';

const signin = {
  executionId: 'e1', flowStatus: 'INCOMPLETE', type: 'VIEW', challengeToken: 'c1',
  data: {
    inputs: [
      { ref: 'input_001', identifier: 'username', type: 'TEXT_INPUT', required: true },
      { ref: 'input_002', identifier: 'password', type: 'PASSWORD_INPUT', required: true },
    ],
    actions: [{ ref: 'action_001' }, { ref: 'action_forgot_password' }, { ref: 'action_signup' }],
    meta: {
      components: [
        { id: 'image', type: 'IMAGE' },
        { id: 'text_001', type: 'TEXT', variant: 'HEADING_1', label: '{{ t(signin:forms.credentials.title) }}' },
        {
          id: 'block_001', type: 'BLOCK', components: [
            { id: 'input_001', ref: 'username', type: 'TEXT_INPUT', label: 'Email or username' },
            { id: 'input_002', ref: 'password', type: 'PASSWORD_INPUT', label: 'Password' },
            { id: 'action_001', type: 'ACTION', variant: 'PRIMARY', label: 'Sign in' },
          ],
        },
      ],
    },
  },
};

const kindOf = (id) => (id === 'email' ? 'EMAIL_INPUT' : id === 'password' ? 'PASSWORD_INPUT' : 'TEXT_INPUT');

const signup = {
  executionId: 'e1', flowStatus: 'INCOMPLETE', type: 'VIEW',
  data: {
    inputs: ['given_name', 'family_name', 'email', 'password', 'username'].map((identifier) => ({
      identifier, type: kindOf(identifier), required: identifier !== 'username',
    })),
    actions: [{ ref: 'action_create' }],
    meta: {
      components: [{
        id: 'b', type: 'BLOCK', components: ['given_name', 'family_name', 'email', 'password'].map((ref) => ({
          id: `input_${ref}`, ref, type: kindOf(ref),
        })),
      }],
    },
  },
};

test('templates resolve from translations and meta, unknown keys leave nothing', () => {
  const tr = { signin: { 'forms.credentials.title': 'Sign in' } };
  assert.equal(resolve('{{ t(signin:forms.credentials.title) }}', tr), 'Sign in');
  assert.equal(resolve('to {{ meta(application.name) }}', {}, { application: { name: 'Console' } }), 'to Console');
  assert.equal(resolve('{{ t(x:y) }}'), '');
  assert.equal(resolve('{{i18n(validation:email.invalid)}}'), 'Enter a valid email address.');
});

test('rich text keeps text, action links and https links only', () => {
  const html = '<p class="x"><span>New here? </span><a href="#" data-action-ref="action_signup">Create account</a></p>';
  assert.deepEqual(parseRich(html), [
    { kind: 'text', text: 'New here? ' }, { kind: 'action', ref: 'action_signup', text: 'Create account' },
  ]);
  const terms = parseRich('<p>Agree to the <a href="https://cxt2.xyz/terms" target="_blank">Terms</a>.</p>');
  assert.deepEqual(terms[1], { kind: 'link', href: 'https://cxt2.xyz/terms', text: 'Terms' });
});

test('rich text drops scripts, handlers and javascript links', () => {
  const html = '<img src=x onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">x</a> &lt;b&gt;';
  const parts = parseRich(html);
  assert.ok(parts.every((p) => p.kind === 'text'));
  const text = parts.map((p) => p.text).join('');
  assert.ok(!text.includes('<script') && !text.includes('onerror'));
  assert.ok(text.includes('<b>'));  // shown as text, never as markup
});

test('steps are told apart by what they ask for', () => {
  assert.equal(stepOf(signin), 'signin');
  assert.equal(stepOf(signup), 'signup');
  const asking = (identifier) => ({
    data: { inputs: [{ identifier, type: kindOf(identifier) }], actions: [{ ref: 'a' }] },
  });
  assert.equal(stepOf(asking('password')), 'new-password');
  assert.equal(stepOf(asking('username')), 'recovery');
  assert.equal(stepOf({ data: { meta: { components: [{ type: 'TEXT', label: 'Check your email' }] } } }), 'message');
});

test('unknown components hand off, known ones and a hidden username do not', () => {
  assert.equal(needsHandoff(signin), false);
  assert.equal(needsHandoff(signup), false);
  const odd = structuredClone(signin);
  odd.data.meta.components.push({ id: 'p', type: 'PASSKEY_BUTTON' });
  assert.equal(needsHandoff(odd), true);
  const hiddenOther = structuredClone(signin);
  hiddenOther.data.inputs.push({ identifier: 'mobile_number', type: 'TEXT_INPUT' });
  assert.equal(needsHandoff(hiddenOther), true);
});

test('the username of a sign-up is the email', () => {
  const username = signup.data.inputs.find((i) => i.identifier === 'username');
  assert.equal(derived(username, signup), true);
  const typed = { given_name: ' Ada ', family_name: 'Lovelace', email: ' ada@example.com ', password: ' pw ' };
  assert.deepEqual(inputsFor(signup, typed), {
    given_name: 'Ada', family_name: 'Lovelace', email: 'ada@example.com', password: ' pw ', username: 'ada@example.com',
  });
});

test('the browser checks required fields and the email shape', () => {
  const errors = validate(signup, { email: 'nope' }, { given_name: 'First name' });
  assert.equal(errors.given_name, 'First name is required.');
  assert.equal(errors.email, 'Enter a valid email address.');
  assert.equal(errors.username, undefined);
  assert.deepEqual(validate(signin, { username: 'admin', password: 'x' }), {});
});

test('errors read as our sentences, a lockout as ThunderID says it', () => {
  const taken = { code: 'FET-1', message: { key: 'x', params: { attribute: 'email' } } };
  assert.equal(errorText(taken, 'signup'), 'That email has an account. Sign in instead.');
  const wrong = { message: { key: 'flows.executor.errors.invalid_credentials' } };
  assert.equal(errorText(wrong, 'signin'), 'Email or password is wrong.');
  assert.equal(errorText({ code: 'FES-1004' }, 'signin'), 'This page expired. Start again.');
  const locked = 'Account locked until 10:00';
  assert.equal(errorText({ message: { defaultValue: locked } }, 'signin'), locked);
  assert.equal(errorText({}, 'signin'), 'Something went wrong. Try again.');
});

test('handoff keeps the route and the query', () => {
  const at = 'https://thunder.cxt2.xyz';
  assert.equal(handoffUrl(`${at}/`, '/gate/device', '?a=1'), `${at}/gate/device?a=1`);
  assert.equal(handoffUrl('https://thunder.cxt2.xyz', '/gate/', ''), 'https://thunder.cxt2.xyz/gate/signin');
});

test('the product name never names the provider', () => {
  assert.equal(productOf({ name: 'Context Gateway Control' }), 'Context Gateway Control');
  assert.equal(productOf({ name: 'Context Gateway Console' }), 'Context Gateway');
  assert.equal(productOf(undefined), 'Context Gateway');
});
