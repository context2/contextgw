// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The sign-in, sign-up and password reset pages under /gate/, driving the identity service's flow API from the browser.
import { Loading } from '../ui/Loading';
import { Screen } from '../ui/Screen';
import './gate.css';
import { Alert, Anchor, Button, Group, Stack } from '../ui/kit';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTitle } from '../ui';
import { Logo } from '../ui/Logo';
import { ThemeToggle } from '../ui/Shell';
import { FlowFailure, type Meta, callback, identity, meta as loadMeta, start, startFlow, submit } from './flow';
import { FlowRenderer, type Hints, primaryOf } from './FlowRenderer';
import { Handoff } from './Handoff';
import {
  type FlowResponse, type Step, errorText, inputsFor, needsHandoff, productOf, resolve, stepOf, validate,
} from './logic';
import { ConfirmPassword, newPasswordHints, recoveryHints } from './Recovery';
import { signInHints } from './SignIn';
import { signUpHints } from './SignUp';

const DRAWN = ['/signin', '/signup', '/recovery'];
const KEPT = 'cx.gate.flow';

interface Kept { executionId: string; authId: string; challengeToken?: string }
const readKept = (): Kept | null => {
  try { return JSON.parse(sessionStorage.getItem(KEPT) ?? 'null'); } catch { return null; }
};
const keep = (k: Kept | null) => {
  try {
    if (k) sessionStorage.setItem(KEPT, JSON.stringify(k)); else sessionStorage.removeItem(KEPT);
  } catch { /* storage may be blocked */ }
};

export default function GateApp() {
  const route = window.location.pathname.replace(/\/+$/, '').replace(/^\/gate/, '') || '/signin';
  return (
    <div className="signin gate">
      <header className="signin-top"><Logo size={24} /><ThemeToggle /></header>
      <main className="signin-main">
        <div className="signin-form gate-card">
          {DRAWN.includes(route) ? <Flow route={route} /> : <Handoff />}
        </div>
      </main>
    </div>
  );
}

type View =
  | { phase: 'loading' }
  | { phase: 'step'; step: FlowResponse }
  | { phase: 'done'; title: string; text: string }
  | { phase: 'failed'; text: string }
  | { phase: 'handoff'; search: string };

const TITLES: Record<Step, string> = {
  signin: 'Sign in', signup: 'Create your account', recovery: 'Reset your password',
  'new-password': 'Choose a new password', message: 'Check your email', other: 'Sign in',
};

function hintsFor(kind: Step, product: string): Hints {
  if (kind === 'signin') return signInHints(product);
  if (kind === 'signup') return signUpHints(product);
  if (kind === 'recovery') return recoveryHints;
  if (kind === 'new-password') return newPasswordHints;
  return {};
}

const firstValues = (r: FlowResponse) =>
  Object.fromEntries((r.data?.inputs ?? []).filter((i) => i.defaultValue).map((i) => [i.identifier, i.defaultValue!]));

function Flow({ route }: { route: string }) {
  const query = useRef(new URLSearchParams(window.location.search)).current;
  const kept = useRef<Kept | null>(null);
  const started = useRef(false);
  const last = useRef<Step>('signin');
  const [view, setView] = useState<View>({ phase: 'loading' });
  const [info, setInfo] = useState<Meta>({ translations: {}, registration: true, recovery: true });
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState('');
  const product = productOf(info.application);
  const home = info.application?.url || '/';
  const step = view.phase === 'step' ? view.step : null;
  const kind = step ? stepOf(step) : last.current;
  useTitle(view.phase === 'step' ? TITLES[kind] : view.phase === 'done' ? view.title : 'Sign in');

  const leave = useCallback(async (assertion: string) => {
    window.location.replace(await callback(kept.current?.authId ?? '', assertion));
  }, []);

  // Moves on from a response: the next step, back to the app, or to the stock page for what is not drawn here
  const handle = useCallback(async (r: FlowResponse, previous: FlowResponse | null) => {
    const authId = kept.current?.authId ?? '';
    if (r.executionId) kept.current = { executionId: r.executionId, authId, challengeToken: r.challengeToken };
    keep(r.flowStatus === 'INCOMPLETE' || (r.flowStatus === 'ERROR' && r.executionId) ? kept.current : null);
    if (r.type === 'REDIRECTION' && r.data?.redirectURL) {
      window.location.assign(r.data.redirectURL);
      return;
    }
    if (r.flowStatus === 'COMPLETE') {
      if (r.assertion && authId) return leave(r.assertion);
      const reset = last.current === 'new-password' || last.current === 'recovery';
      setView(reset
        ? { phase: 'done', title: 'Password changed', text: 'Sign in with your new password.' }
        : { phase: 'done', title: 'You are all set', text: 'Go on to sign in.' });
      return;
    }
    if (r.flowStatus === 'ERROR') {
      const failure = r.errorAssertion ?? r.error?.errorAssertion;
      if (failure && authId) return leave(failure);
      const text = errorText(r.error, last.current, info.translations);
      if (r.executionId && previous) setAlert(text); else setView({ phase: 'failed', text });
      return;
    }
    if (needsHandoff(r)) {
      const q = new URLSearchParams(query);
      if (r.executionId) q.set('executionId', r.executionId);
      if (authId) q.set('authId', authId);
      setView({ phase: 'handoff', search: `?${q}` });
      return;
    }
    const now = stepOf(r);
    const retry = !!(r.data?.fieldErrors?.length || r.error);
    if (!(retry && previous && stepOf(previous) === now)) {
      setValues(firstValues(r));
      setConfirm('');
    }
    const said = (m: string) => resolve(m, info.translations) || 'Check this field.';
    setErrors(Object.fromEntries((r.data?.fieldErrors ?? []).map((f) => [f.identifier, said(f.message)])));
    setAlert(r.error ? errorText(r.error, now, info.translations) : '');
    last.current = now;
    setView({ phase: 'step', step: r });
  }, [query, info.translations, leave]);

  const fail = useCallback((e: unknown) => {
    if (e instanceof FlowFailure) {
      if (e.body.errorAssertion && kept.current?.authId) {
        void leave(e.body.errorAssertion);
        return;
      }
      const text = errorText({ code: e.body.code, message: e.body.message }, last.current, info.translations);
      setView({ phase: 'failed', text });
      return;
    }
    // the identity service did not answer this page (a network or cross-origin refusal): its own page takes over
    setView({ phase: 'handoff', search: window.location.search });
  }, [info.translations, leave]);

  useEffect(() => {
    if (started.current) return;  // once per page, also under strict mode: an execution is resumed only once
    started.current = true;
    const ref = query.get('ref');
    const applicationId = query.get('applicationId');
    void loadMeta({ ref, applicationId }).then(setInfo);
    const fromUrl = query.get('executionId');
    const stored = readKept();
    const executionId = fromUrl ?? stored?.executionId ?? '';
    const authId = query.get('authId') ?? (stored?.executionId === executionId ? stored.authId : '');
    const challengeToken = fromUrl ? undefined : stored?.challengeToken;
    kept.current = executionId ? { executionId, authId, challengeToken } : null;
    const token = query.get('inviteToken');
    const clean = new URLSearchParams(query);
    ['executionId', 'authId', 'inviteToken'].forEach((k) => clean.delete(k));
    window.history.replaceState(null, '', `${window.location.pathname}${clean.size ? `?${clean}` : ''}`);
    const begin = async (): Promise<FlowResponse | null> => {
      if (executionId) return start(executionId, token ? { inviteToken: token } : undefined);
      const app = applicationId || (query.get('app') === 'console' ? (await identity()).consoleAppId : '');
      if (!app) return null;
      const type = route === '/recovery' ? 'RECOVERY' : route === '/signup' ? 'REGISTRATION' : 'AUTHENTICATION';
      return startFlow(app, type);
    };
    begin().then((r) => {
      if (r) return handle(r, null);
      if (route === '/recovery') setView({ phase: 'handoff', search: window.location.search });
      else setView({ phase: 'failed', text: 'Open sign-in from the app to begin.' });
    }, fail);
  }, [query, route, handle, fail]);

  const act = async (action: string) => {
    if (!step || !kept.current) return;
    const primary = action === primaryOf(step);
    if (primary) {
      const found = validate(step, values, hintsFor(kind, product).labels);
      if (kind === 'new-password' && !found.password && confirm !== (values.password ?? '')) {
        found.confirm = 'The passwords do not match.';
      }
      setErrors(found);
      if (Object.keys(found).length) return;
    }
    setBusy(action);
    setAlert('');
    try {
      const { executionId, challengeToken } = kept.current;
      await handle(await submit(executionId, action, primary ? inputsFor(step, values) : {}, challengeToken), step);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const primary = step && primaryOf(step);
    if (primary && !busy) void act(primary);
  };

  if (view.phase === 'handoff') return <Handoff search={view.search} />;
  if (view.phase === 'loading') {
    return (
      <Loading compact />
    );
  }
  if (view.phase === 'done' || view.phase === 'failed') {
    if (view.phase === 'done') {
      return (
        <Screen bare art="check" title={view.title} text={view.text}
          actions={<Button component="a" href={home} size="sm">Sign In</Button>} />
      );
    }
    const expired = /expired/i.test(view.text);
    const lost = /^open sign-in/i.test(view.text);
    return (
      <Screen bare art={expired ? 'clock' : lost ? 'door' : 'alert'}
        title={expired ? 'This page expired' : lost ? 'Start from the app' : 'Sign in failed'} text={expired ? 'Start again.' : view.text}
        actions={<Button component="a" href={home} size="sm">{lost ? 'Go to sign in' : 'Try Again'}</Button>} />
    );
  }
  const changed = (id: string, v: string) => {
    setValues((s) => ({ ...s, [id]: v }));
    setErrors((s) => ({ ...s, [id]: '' }));
  };
  const confirmed = (v: string) => {
    setConfirm(v);
    setErrors((s) => ({ ...s, confirm: '' }));
  };
  return (
    <form onSubmit={onSubmit} noValidate aria-busy={!!busy}>
      <Stack gap="md">
        {alert && <Alert color="red" variant="light" role="alert">{alert}</Alert>}
        <FlowRenderer step={view.step} kind={kind} values={values} errors={errors} busy={busy}
          translations={info.translations} meta={{ application: info.application ?? {} }}
          hints={hintsFor(kind, product)}
          onAction={(a) => void act(a)} onChange={changed}
          extra={kind === 'new-password'
            ? <ConfirmPassword value={confirm} error={errors.confirm} busy={!!busy} onChange={confirmed} />
            : undefined} />
        {kind === 'message' && <Group justify="center"><Anchor href={home} size="sm">Back to sign in</Anchor></Group>}
      </Stack>
    </form>
  );
}
