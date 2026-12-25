// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// An access checker: name a document and a caller, see whether it may read it, why, and which rules matched.
import { Box, Chip, Typography } from '@wso2/oxygen-ui';
import { Alert, Autocomplete, Button, FormActions, Group, SegmentedControl, Select, Skeleton, Stack } from '../ui/kit';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { UserPicker } from '../ui/UserPicker';
import { api, useApi } from '../api';
import { ErrorBlock, FormGrid, Page, Section } from '../ui';
import { NameAvatar } from '../ui/NameAvatar';
import { GroupsInput, useGroupChoices } from './groupPicker';
import { useCopy } from '../ui/copy';
import { Check, CircleCheck, CircleX, Copy, Info, Minus } from '../icons';

interface Decision { space_id: string; allowed: boolean; reason: string; space_read: string[]; document_read: string[] }
interface Request { kind: 'document' | 'skill'; skill: string; version: string; space: string; document_id: string; subject: string; act: string; groups: string[] }
interface SkillInfo { name: string; description: string; latest: number | null; versions: number }
interface SkillCheck { allowed: boolean; reasons: { kind: string; ok: boolean | null; text: string }[]; version: number | null; latest: number | null; files: number; matched: string[] }
interface SpaceInfo { space_id: string; name: string; description?: string }
interface GraphSpace { space_id: string; documents: { document_id: string; title?: string }[] }
type Step = { state: 'ok' | 'no' | 'off' | 'info'; text: ReactNode };

const EMPTY: Request = { kind: 'document', skill: '', version: '', space: '', document_id: '', subject: '', act: '', groups: [] };

// The last request lives in the address, so a reload or a shared link checks it again
function fromUrl(): Request {
  const q = new URLSearchParams(window.location.search);
  return {
    kind: q.get('kind') === 'skill' ? 'skill' : 'document', skill: q.get('skill') ?? '', version: q.get('version') ?? '',
    space: q.get('space') ?? '', document_id: q.get('doc') ?? '', subject: q.get('agent') ?? '', act: q.get('act') ?? '',
    groups: (q.get('groups') ?? '').split(',').map((g) => g.trim()).filter(Boolean),
  };
}
function toUrl(r: Request) {
  const q = new URLSearchParams(window.location.search);
  const put = (k: string, v: string) => (v ? q.set(k, v) : q.delete(k));
  put('kind', r.kind === 'skill' ? 'skill' : '');
  put('skill', r.kind === 'skill' ? r.skill : ''); put('version', r.kind === 'skill' ? r.version : '');
  put('space', r.kind === 'skill' ? '' : r.space); put('doc', r.kind === 'skill' ? '' : r.document_id); put('agent', r.subject); put('act', r.act); put('groups', r.groups.join(','));
  const s = q.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
}

// The rules on a list that name this caller: the agent, the person it acts for, one of its groups, or everyone
function matching(list: string[], r: Request): string[] {
  const mine = new Set([`agent:${r.subject}`, r.subject, ...(r.act ? [`user:${r.act}`] : []), ...r.groups.map((g) => `group:${g}`), '*']);
  return list.filter((g) => mine.has(g));
}
const ruleLabel = (g: string) => (g === '*' ? 'Everyone' : g.replace(/^(agent|user|group):/, (_, k: string) => `${k[0].toUpperCase()}${k.slice(1)} `));

// The checks in the order the gateway makes them, in plain words
function steps(d: Decision, r: Request): Step[] {
  if (d.reason === 'allowed as an admin') return [{ state: 'info', text: <><b>{r.subject}</b> is an admin, so it reads every document.</> }];
  const space = d.reason !== 'no read grant on the space';
  const out: Step[] = [
    space
      ? { state: 'ok', text: <>The space <b>{d.space_id}</b> lets this caller read.</> }
      : { state: 'no', text: <>The space <b>{d.space_id}</b> does not let this caller read.</> },
    !space
      ? { state: 'off', text: <>The document's own list was not checked.</> }
      : d.allowed
        ? { state: 'ok', text: <>The document's own list includes this caller.</> }
        : { state: 'no', text: <>The document's own list leaves this caller out.</> },
  ];
  if (r.act) out.push({ state: 'info', text: <>Acting for <b>{r.act}</b>, so only what they may read counts.</> });
  return out;
}

const SKILL_STEP = (r: SkillCheck['reasons'][number]): Step => ({ state: r.ok === true ? 'ok' : r.ok === false ? 'no' : 'info', text: r.text });

const ICON = {
  ok: { icon: <CircleCheck size={20} />, color: 'success.main', label: 'Passed' },
  no: { icon: <CircleX size={20} />, color: 'error.main', label: 'Failed' },
  off: { icon: <Minus size={20} />, color: 'text.secondary', label: 'Not checked' },
  info: { icon: <Info size={20} />, color: 'primary.main', label: 'Note' },
};

function Why({ items }: { items: Step[] }) {
  return (
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {items.map((s, i) => (
        <Box component="li" key={i} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, fontSize: '0.875rem', lineHeight: '20px' }}>
          <Box component="span" role="img" aria-label={ICON[s.state].label} sx={{ display: 'inline-flex', flexShrink: 0, color: ICON[s.state].color }}>{ICON[s.state].icon}</Box>
          <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere', color: s.state === 'off' ? 'text.secondary' : 'text.primary' }}>{s.text}</Box>
        </Box>
      ))}
    </Box>
  );
}

function Rules({ label, rules }: { label: string; rules: string[] }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '120px minmax(0, 1fr)' }, gap: { xs: 0.75, sm: 2 }, alignItems: 'center' }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>{label}</Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, minWidth: 0 }}>
        {rules.length
          ? rules.map((g) => <Chip key={g} label={ruleLabel(g)} variant="outlined" />)
          : <Typography variant="body2" sx={{ color: 'text.secondary' }}>None match</Typography>}
      </Box>
    </Box>
  );
}

const skillSummary = (c: SkillCheck, r: Request) => [
  `Can ${r.subject} load the skill ${r.skill}${r.version ? ` version ${r.version}` : ''}? ${c.allowed ? 'Allowed' : 'Denied'}`,
  ...(r.groups.length ? [`Groups: ${r.groups.join(', ')}`] : []), ...(r.act ? [`Acting for: ${r.act}`] : []),
  ...c.reasons.map((x) => `- ${x.text}`),
].join('\n');

const summary = (results: Decision[], r: Request) => [
  `Can ${r.subject} read ${r.document_id}? ${results.some((d) => d.allowed) ? 'Allowed' : 'Denied'}`,
  ...(r.groups.length ? [`Groups: ${r.groups.join(', ')}`] : []), ...(r.act ? [`Acting for: ${r.act}`] : []),
  ...results.map((d) => `Space ${d.space_id}: ${d.allowed ? 'allowed' : d.reason}`),
].join('\n');

export default function Access() {
  const choices = useGroupChoices();
  const [form, setForm] = useState<Request>(fromUrl);
  const [state, setState] = useState<{ busy?: boolean; error?: string; results?: Decision[]; skill?: SkillCheck; asked?: Request }>({});
  const skills = useApi<{ skills: SkillInfo[] }>('/admin/console/skills');
  const [skillCheck, setSkillCheck] = useState<boolean>(false);  // the skill check exists on this gateway
  useEffect(() => {
    api('/admin/console/skills/access', 'POST', {}).then(() => setSkillCheck(true))
      .catch((e: unknown) => setSkillCheck([400, 422].includes((e as { status?: number }).status ?? 0)));  // it exists and refused the empty ask
  }, []);
  const [copied, copy] = useCopy();
  const graph = useApi<{ spaces: GraphSpace[] }>('/graph');
  const status = useApi<{ spaces: SpaceInfo[] }>('/admin/status');
  const agents = useApi<{ agents: { agent: string }[] }>('/admin/console/agents');
  const spaces = useMemo((): SpaceInfo[] => status.data?.spaces ?? graph.data?.spaces.map((g) => ({ space_id: g.space_id, name: g.space_id })) ?? [], [status.data, graph.data]);
  const spaceData = spaces.map((sp) => ({ value: sp.space_id, label: sp.name, description: sp.description }));
  const docs = useMemo(() => graph.data?.spaces.find((g) => g.space_id === form.space)?.documents ?? [], [graph.data, form.space]);
  const titles = new Map(docs.map((d) => [d.document_id, d.title ?? d.document_id]));
  // A typed space/doc ID picks its space too
  const typeDocument = (text: string) => {
    const cut = text.indexOf('/');
    const head = cut > 0 ? text.slice(0, cut) : '';
    if (head && head !== form.space && spaces.some((sp) => sp.space_id === head)) set({ space: head, document_id: text.slice(cut + 1) });
    else set({ document_id: text });
  };
  const names = agents.data?.agents.map((a) => a.agent) ?? [];
  const agentData = [...names, ...(form.subject && !names.includes(form.subject) ? [form.subject] : [])].map((a) => ({ value: a, label: a }));
  const set = (patch: Partial<Request>) => setForm({ ...form, ...patch });
  const doc = form.document_id.trim();
  const who = form.subject.trim();
  const skillKind = form.kind === 'skill' && skillCheck;
  const skillList = skills.data?.skills ?? [];
  const pickedSkill = skillList.find((k) => k.name === form.skill);
  const missing = skillKind ? (!form.skill && !who ? 'Choose a skill and an agent' : !form.skill ? 'Choose a skill' : !who ? 'Choose an agent' : '') : !form.space ? 'Pick a space, a document and an agent' : !doc && !who ? 'Enter a document and an agent' : !doc ? 'Enter a document' : !who ? 'Choose an agent' : '';

  const check = async (r: Request) => {
    const asked = { ...r, document_id: r.document_id.trim(), subject: r.subject.trim(), act: r.act.trim() };
    toUrl(asked);
    setState({ busy: true, asked });
    if (asked.kind === 'skill') {
      try {
        const skill = await api<SkillCheck>('/admin/console/skills/access', 'POST', {
          name: asked.skill, agent: asked.subject, groups: asked.groups, ...(asked.version && { version: Number(asked.version) }), ...(asked.act && { user: asked.act }),
        });
        setState({ skill, asked });
      } catch (e) {
        setState({ error: (e as Error).message, asked });
      }
      return;
    }
    try {
      const { results } = await api<{ results: Decision[] }>('/admin/console/explain', 'POST', {
        document_id: asked.document_id, subject: asked.subject, groups: asked.groups, ...(asked.act && { act: asked.act }),
      });
      setState({ results, asked });
    } catch (e) {
      setState({ error: (e as Error).message, asked });
    }
  };
  // A request in the address is checked on arrival
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => { const r = fromUrl(); if (r.subject && (r.kind === 'skill' ? r.skill : r.space && r.document_id)) void check(r); }, []);

  const asked = state.asked ?? EMPTY;
  // The chosen space's answer; every space holding the document when the chosen one does not
  const shown = state.results && (state.results.some((d) => d.space_id === asked.space) ? state.results.filter((d) => d.space_id === asked.space) : state.results);
  const allowed = !!shown?.some((d) => d.allowed);
  return (
    <Page title="Access" description="See who can read a document or skill.">
      <Section title="Request" description={skillKind ? 'The skill and who asks for it.' : 'The document and who asks for it.'}
        actions={skillCheck && (
          <SegmentedControl aria-label="What to check" value={form.kind} onChange={(kind: string) => set({ kind: kind as Request['kind'] })}
            data={[{ value: 'document', label: 'Document' }, { value: 'skill', label: 'Skill' }]} />
        )}
        footer={(
          <FormActions hint={missing}>
            <Button type="submit" form="access-check" loading={state.busy} disabled={!!missing} disabledReason={missing}>Check access</Button>
          </FormActions>
        )}>
        <form id="access-check" onSubmit={(e) => { e.preventDefault(); if (!missing) void check(form); }}>
          <FormGrid>
            {skillKind ? (<>
            <Select label="Skill" required placeholder={skills.loading ? 'Loading skills' : 'Choose a skill'} value={form.skill || null}
              data={skillList.map((k) => ({ value: k.name, label: k.name, description: k.description, latest: k.latest }))}
              description={!skills.loading && !skillList.length ? 'No skills yet' : undefined}
              onChange={(skill: string | null) => set({ skill: skill ?? '', version: '' })}
              renderOption={({ option }: { option: { label: string; description?: string; latest?: number | null } }) => (
                <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, width: '100%', py: 0.5 }}>
                  <Box component="span" sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                    <span>{option.label}</span>
                    {option.description && <Typography component="span" sx={{ fontSize: '0.75rem', color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{option.description}</Typography>}
                  </Box>
                  {option.latest ? <Chip label={`v${option.latest}`} variant="outlined" /> : null}
                </Box>
              )} />
            <Select label="Version" value={form.version || 'latest'} disabled={!pickedSkill} description={pickedSkill ? 'Latest is the one agents get' : 'Pick a skill first'}
              data={[{ value: 'latest', label: pickedSkill?.latest ? `Latest (v${pickedSkill.latest})` : 'Latest' },
                ...Array.from({ length: pickedSkill?.versions ?? 0 }, (_, i) => ({ value: String(i + 1), label: `Version ${i + 1}` })).reverse()]}
              onChange={(v: string | null) => set({ version: !v || v === 'latest' ? '' : v })} />
            </>) : (<>
            <Select label="Space" required placeholder={status.loading && graph.loading ? 'Loading spaces' : 'Choose a space'} data={spaceData} value={form.space || null} onChange={(space: string | null) => set({ space: space ?? '', document_id: '' })}
              renderOption={({ option }: { option: { label: string; description?: string } }) => (
                <Box component="span" sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, py: 0.5 }}>
                  <span>{option.label}</span>
                  {option.description && <Typography component="span" sx={{ fontSize: '0.75rem', color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis' }}>{option.description}</Typography>}
                </Box>
              )} />
            <Autocomplete label="Document" required placeholder={form.space ? 'Search or type an ID' : 'handbook/deploy'} data={docs.map((d) => d.document_id)}
              value={form.document_id} disabled={!form.space} description={form.space ? undefined : 'Pick a space first'}
              onChange={typeDocument} nothingFoundMessage="No documents match"
              filter={({ options: opts, search }: { options: { value: string }[]; search: string }) => {
                const q = search.trim().toLowerCase();
                return opts.filter((o) => !q || `${o.value} ${titles.get(o.value) ?? ''}`.toLowerCase().includes(q));
              }}
              renderOption={({ option }: { option: { value: string } }) => (
                <Box component="span" sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, py: 0.5 }}>
                  <span>{titles.get(option.value) ?? option.value}</span>
                  <Typography component="span" sx={{ fontSize: '0.75rem', color: 'text.secondary', fontFamily: 'var(--mono)' }}>{form.space}/{option.value}</Typography>
                </Box>
              )} />
            </>)}
            <Select label="Agent" required placeholder={agents.loading ? 'Loading agents' : 'Choose an agent'} data={agentData} value={form.subject || null}
              disabled={agents.loading && !names.length} onChange={(subject: string | null) => set({ subject: subject ?? '' })}
              leftSection={who ? <NameAvatar name={who} kind="agent" size={22} /> : undefined}
              renderOption={({ option }: { option: { value: string } }) => <Group gap="sm" wrap="nowrap"><NameAvatar name={option.value} kind="agent" size={24} /><span>{option.value}</span></Group>} />
            <UserPicker label="Acting for" description="Optional user" value={form.act} onChange={(act) => set({ act })} />
          </FormGrid>
          <Box sx={{ mt: 2.5 }}>
            <GroupsInput label="Groups" placeholder="engineering" description="Enter or a comma adds one" value={form.groups} data={choices}
              onChange={(groups) => set({ groups })} />
          </Box>
        </form>
      </Section>

      {(state.busy || state.error || state.results || state.skill) && (
        <Section title="Result" description={asked.kind === 'skill' ? 'Whether the caller can load it.' : 'Whether the caller can read it.'}
          actions={(state.results || state.skill) && (
            <Button variant="default" leftSection={copied ? <Check /> : <Copy />}
              onClick={() => copy(state.skill ? skillSummary(state.skill, asked) : summary(state.results!, asked))}>
              {copied ? 'Copied' : 'Copy result'}
            </Button>
          )}>
          {state.busy && (
            <Stack gap="md" aria-busy="true" aria-label="Checking access">
              <Skeleton height={64} />
              <Skeleton height={16} width="70%" /><Skeleton height={16} width="55%" /><Skeleton height={24} width="40%" />
            </Stack>
          )}
          {state.error && <ErrorBlock error={state.error} onRetry={() => void check(asked)} />}
          {state.skill && (
            <Stack gap="lg">
              <Alert color={state.skill.allowed ? 'green' : 'red'} title={state.skill.allowed ? 'Allowed' : 'Denied'} role="status">
                {state.skill.allowed
                  ? <><b>{asked.subject}</b> can load the skill <b>{asked.skill}</b>.</>
                  : <><b>{asked.subject}</b> cannot load the skill <b>{asked.skill}</b>.</>}
              </Alert>
              <Stack gap="md">
                <Typography component="h3" sx={{ fontSize: '0.875rem', fontWeight: 600 }}>Why</Typography>
                <Why items={state.skill.reasons.map(SKILL_STEP)} />
              </Stack>
              <Stack gap="sm">
                <Rules label="Read rules" rules={state.skill.matched} />
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '120px minmax(0, 1fr)' }, gap: { xs: 0.75, sm: 2 } }}>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>Agent receives</Typography>
                  <Typography variant="body2">
                    {state.skill.allowed && state.skill.version
                      ? `Version ${state.skill.version}${state.skill.latest === state.skill.version ? ' (latest served)' : ''}, ${state.skill.files} ${state.skill.files === 1 ? 'file' : 'files'}`
                      : 'Nothing'}
                  </Typography>
                </Box>
              </Stack>
            </Stack>
          )}
          {shown && (
            <Stack gap="lg">
              <Alert color={allowed ? 'green' : 'red'} title={allowed ? 'Allowed' : 'Denied'} role="status">
                {allowed
                  ? <><b>{asked.subject}</b> can read <b>{asked.document_id}</b>.</>
                  : <><b>{asked.subject}</b> cannot read <b>{asked.document_id}</b>.</>}
              </Alert>
              {shown.map((d) => (
                <Stack key={d.space_id} gap="md">
                  <Typography component="h3" sx={{ fontSize: '0.875rem', fontWeight: 600 }}>
                    {shown.length > 1 ? `Why, in space ${d.space_id}` : 'Why'}
                  </Typography>
                  <Why items={steps(d, asked)} />
                  <Stack gap="sm">
                    <Rules label="Space rules" rules={matching(d.space_read, asked)} />
                    <Rules label="Document rules" rules={matching(d.document_read, asked)} />
                  </Stack>
                </Stack>
              ))}
            </Stack>
          )}
        </Section>
      )}
    </Page>
  );
}
