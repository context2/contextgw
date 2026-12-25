// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Group, Select, Stack, Text, TextInput } from '../../ui/kit';
import { Box } from '@wso2/oxygen-ui';
import { FormRow, SaveActions, TextChip } from '../../ui/DetailParts';
import { type ChangeEvent, useState } from 'react';
import { api, ApiError } from '../../api';
import { Upload } from '../../icons';
import { Page, Section, notify, toast, useGo } from '../../ui';
import { PageTabs, type TabItem, goToTab, useTab } from '../../ui/PageTabs';
import { Grants } from '../SpaceForm';
import { Editor, TEMPLATE, withName } from './Editor';
import { SKILLS, type Verdict, type VersionState, needsPlan, skillPath, sizeLabel } from './types';
import { Teaser } from './Teaser';

const NAME = /^[a-z0-9](?:[a-z0-9]|-(?!-))*[a-z0-9]$|^[a-z0-9]$/;
const MAX_FILE = 1 << 20;
const MAX_TOTAL = 8 << 20;
const MAX_FILES = 200;

interface Made { name: string; version: number; state: VersionState; verdict: Verdict; findings_count?: number; unchanged?: boolean }
interface Imported { imported: { name: string; version: number; state: VersionState; verdict: Verdict }[]; skipped: { path: string; reason: string }[] }
type Picked = { kind: 'folder'; files: { path: string; data: string }[]; bytes: number; name: string }
  | { kind: 'zip'; zip: string; bytes: number; name: string } | { kind: 'file'; text: string; bytes: number; name: string };

const TABS: TabItem[] = [{ value: 'write', label: 'Write' }, { value: 'upload', label: 'Upload' }, { value: 'git', label: 'Import from Git' }];

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

// A new skill, or with `name` a new version of one; the same three ways in either case
export default function NewSkill({ name: existing, latest }: { name?: string; latest?: number }) {
  const go = useGo();
  const [tab, setTab] = useTab(TABS);
  const [name, setName] = useState(existing ?? '');
  const [text, setText] = useState(TEMPLATE(existing ?? ''));
  const [read, setRead] = useState<string[]>(['*']);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [git, setGit] = useState({ kind: 'github', repo: '', ref: 'main', path: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<Imported | null>(null);
  const [plan, setPlan] = useState(false);

  const nameProblem = !existing && !NAME.test(name) ? 'Use lowercase letters, numbers and single hyphens.' : undefined;
  const leave = () => go('skills', existing);

  const choose = async (e: ChangeEvent<HTMLInputElement>, folder: boolean) => {
    const list = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    setError('');
    if (!list.length) return;
    const bytes = list.reduce((n, f) => n + f.size, 0);
    if (bytes > MAX_TOTAL) { setError(`Skills hold up to ${sizeLabel(MAX_TOTAL)}.`); return; }
    if (folder) {
      const root = list[0].webkitRelativePath.split('/')[0];
      const files = await Promise.all(list.map(async (f) => ({ path: f.webkitRelativePath.split('/').slice(1).join('/'), size: f.size, data: toBase64(await f.arrayBuffer()) })));
      if (files.length > MAX_FILES) { setError(`Skills hold up to ${MAX_FILES} files.`); return; }
      if (list.some((f) => f.size > MAX_FILE)) { setError(`Each file holds up to ${sizeLabel(MAX_FILE)}.`); return; }
      if (!files.some((f) => f.path === 'SKILL.md')) { setError('The folder needs a SKILL.md file.'); return; }
      setPicked({ kind: 'folder', files: files.map(({ path, data }) => ({ path, data })), bytes, name: root });
      if (!existing && !name) setName(root);
    } else if (/\.zip$/i.test(list[0].name)) {
      setPicked({ kind: 'zip', zip: toBase64(await list[0].arrayBuffer()), bytes, name: list[0].name });
    } else {
      setPicked({ kind: 'file', text: await list[0].text(), bytes, name: list[0].name });
    }
  };

  const failed = (e: unknown) => {
    if (e instanceof ApiError && needsPlan(e.message)) setPlan(true);
    setError((e as Error).message);
  };
  const body = () => (tab === 'write' ? { skill_md: existing ? text : withName(text, name) }
    : picked?.kind === 'folder' ? { files: picked.files } : picked?.kind === 'zip' ? { zip: picked.zip } : { skill_md: picked?.text ?? '' });

  const publish = async () => {
    setTried(true);
    if (nameProblem || (tab === 'upload' && !picked) || (!existing && read.length === 0)) return;
    setBusy(true);
    setError('');
    try {
      const key = { 'Idempotency-Key': crypto.randomUUID() };
      const made = existing
        ? await api<Made>(skillPath(existing, '/versions'), 'POST', { ...body(), based_on: latest }, key)
        : await api<Made>(SKILLS, 'POST', { name, ...body(), read, write: [] }, key);
      if (made.unchanged) toast('info', 'Nothing changed, so no new version was made.');
      else if (made.state === 'quarantined') toast('warning', 'The version is held back by a security check.', 'Quarantined');
      else toast('success', `Published version ${made.version}`);
      if (made.state === 'quarantined') goToTab(go, 'skills', 'security', made.name); else go('skills', made.name);
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const importNow = async () => {
    setTried(true);
    if (!git.repo.trim() || read.length === 0) return;
    setBusy(true);
    setError('');
    const result = await notify(api<Imported>(`${SKILLS}/import`, 'POST', { ...git, repo: git.repo.trim(), read }), 'Import finished');
    setBusy(false);
    if (result) setDone(result);
  };

  if (plan) return <Page title="New skill"><Teaser /></Page>;
  return (
    <Page title={existing ? 'New version' : 'New skill'} description={existing ? existing : 'Publish one for your agents.'}
      crumbs={[{ label: 'Skills', to: ['skills'] }, ...(existing ? [{ label: existing, to: ['skills', existing] as [string, string] }] : []),
        { label: existing ? 'New version' : 'New skill' }]}
      tabs={<PageTabs id="new-skill" tabs={TABS} value={tab} onChange={setTab} />}
      actions={done ? undefined : <SaveActions create dirty={false} saving={busy} onSave={tab === 'git' ? importNow : publish} onDiscard={leave}
        saveLabel={tab === 'git' ? 'Import' : existing ? 'Publish version' : 'Publish skill'} discardLabel="Cancel" />}>
      {error && <Alert color="red" variant="light" withCloseButton onClose={() => setError('')}>{error}</Alert>}
      {done ? (
        <Section title="Import finished" description="Each skill was scanned before it went live.">
          <Stack gap="xs">
            {done.imported.map((s) => <Text key={s.name} size="sm"><b>{s.name}</b> version {s.version}, {s.state === 'quarantined' ? 'held back by a security check' : 'published'}.</Text>)}
            {done.skipped.map((s) => <Text key={s.path} size="sm" c="dimmed">Skipped {s.path}. {s.reason}</Text>)}
            <Group><Button onClick={() => go('skills')}>See skills</Button></Group>
          </Stack>
        </Section>
      ) : (
        <>
          {tab === 'git' ? (
            <Section title="Repository" description="Each folder with a SKILL.md becomes a skill.">
              <FormRow label="Host" description="Where the repository lives.">
                <Select aria-label="Host" value={git.kind} data={[{ value: 'github', label: 'GitHub' }, { value: 'gitlab', label: 'GitLab' }]}
                  onChange={(v) => v && setGit({ ...git, kind: v })} />
              </FormRow>
              <FormRow label="Repository" description="Owner and name, as acme/skills.">
                <TextInput aria-label="Repository" required placeholder="acme/skills" value={git.repo} error={tried && !git.repo.trim() && 'Enter a repository'}
                  onChange={(e) => setGit({ ...git, repo: e.currentTarget.value })} />
              </FormRow>
              <FormRow label="Branch or tag" description="The version to read." meta={<TextChip>Default main</TextChip>}>
                <TextInput aria-label="Branch or tag" value={git.ref} onChange={(e) => setGit({ ...git, ref: e.currentTarget.value })} />
              </FormRow>
              <FormRow label="Folder" description="Where the skills live." meta={<TextChip>Optional</TextChip>}>
                <TextInput aria-label="Folder" placeholder="Whole repository" value={git.path} onChange={(e) => setGit({ ...git, path: e.currentTarget.value })} />
              </FormRow>
              {!existing && (
                <FormRow label="Who may use it" description="Everyone, or named groups and agents.">
                  <Grants bare label="Read" required error={tried && read.length === 0} value={read} onChange={setRead} placeholder="group:engineering" />
                </FormRow>
              )}
            </Section>
          ) : (
            <>
              <Section title="Details" description={existing ? 'The skill this version joins.' : 'Its name and who may use it.'}>
                <FormRow label="Name" description="Lowercase letters, numbers and hyphens.">
                  <TextInput aria-label="Skill name" required value={name} disabled={!!existing} placeholder="pdf-forms" className="mono-input"
                    error={tried && nameProblem}
                    onChange={(e) => { const v = e.currentTarget.value.toLowerCase(); setName(v); setText((t) => withName(t, v || 'my-skill')); }} />
                </FormRow>
                {!existing && (
                  <FormRow label="Who may use it" description="Everyone, or named groups and agents.">
                    <Grants bare label="Read" required error={tried && read.length === 0} value={read} onChange={setRead} placeholder="group:engineering" />
                  </FormRow>
                )}
              </Section>
              {tab === 'write' ? (
                <Section title="Instructions" description="Header, then what the agent should do.">
                  <Editor value={text} onChange={setText} />
                </Section>
              ) : (
                <Section title="Files" description="A folder, a zip or one SKILL.md.">
                  <FormRow label="Skill files" description={picked ? `${picked.name}, ${sizeLabel(picked.bytes)}${picked.kind === 'folder' ? `, ${picked.files.length} files` : ''}` : 'Nothing chosen yet.'}>
                    <Group gap={8}>
                      <Button component="label" variant="default" leftSection={<Upload size={16} />}>
                        Choose folder
                        <Box component="input" type="file" hidden aria-label="Choose folder" onChange={(e: ChangeEvent<HTMLInputElement>) => void choose(e, true)}
                          {...{ webkitdirectory: '', directory: '' }} />
                      </Button>
                      <Button component="label" variant="default" leftSection={<Upload size={16} />}>
                        Choose zip or SKILL.md
                        <Box component="input" type="file" hidden aria-label="Choose zip or SKILL.md" {...{ accept: '.zip,.md' }}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => void choose(e, false)} />
                      </Button>
                    </Group>
                    {tried && !picked && <Text size="sm" c="red">Choose files first.</Text>}
                  </FormRow>
                </Section>
              )}
            </>
          )}
        </>
      )}
    </Page>
  );
}
