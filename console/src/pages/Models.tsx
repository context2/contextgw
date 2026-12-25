// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Autocomplete, Badge, DirtyActions, NumberInput, Select, Switch, TextInput, Textarea } from '../ui/kit';
import { useEffect, useState } from 'react';
import { api, useApi } from '../api';
import { ErrorBlock, Page, Section, notify } from '../ui';
import { Inline, SettingGroup, SettingRow } from '../ui/SettingRow';
import { RestartBanner } from '../ui/restart';
import { Loading } from '../ui/Loading';
import { PageTabs, type TabItem, TabPanel, useTab } from '../ui/PageTabs';
import type { PlaygroundInfo } from './playground/types';

interface Models {
  llm_upstream: string | null;
  llm_api_key: string | null;
  llm_api_key_set: boolean;
  llm_model: string;
  playground_system: string | null;
  playground_temperature: number | null;
  playground_max_tokens: number | null;
  playground_knowledge: boolean;
  playground_memory: boolean;
  playground_top_k: number;
  embedder: string;  // 'off', a catalogue key or 'custom'
  embedder_model: string | null;
  reranker: string;
  reranker_model: string | null;
  tokenizer: 'chars' | 'tiktoken';
  contextualizer: 'lead' | 'none' | 'llm';
  extractor: 'links' | 'llm';
  summarizer: 'off' | 'llm';
  rewriter: 'conversation' | 'llm';
  memory: 'verbatim' | 'llm';
  parsing: 'built-in' | 'docling' | 'docling-serve';
  docling_url: string | null;
  docling_ocr: boolean;
  running_embedder: string | null;
  restart_needed: boolean;
  installed: { vector: boolean; onnx: boolean; tiktoken: boolean; documents: boolean; docling: boolean };
  catalogue: { embedders: Listed[]; rerankers: Listed[] };
  reindexing?: boolean;
}
interface Listed { key: string; title: string; detail: string; mb: number }
type Draft = Omit<Models, 'llm_api_key_set' | 'running_embedder' | 'restart_needed' | 'installed' | 'reindexing' | 'catalogue'>;

const SECRET_REF = /^env:[A-Za-z_][A-Za-z0-9_]*$/;
const URL = /^https?:\/\/\S+$/;
const MODEL_ID = /^[\w.\-/]{1,200}$/;
const NEEDS_LLM = 'Needs a language model provider';
// Three tabs, two sections each; the fields each one holds, so a tab can show what still needs fixing
const TABS: TabItem[] = [
  { value: 'llm', label: 'Language model' }, { value: 'search', label: 'Search and indexing' },
  { value: 'documents', label: 'Documents and memory' },
];
const FIELDS: Record<string, (keyof Draft)[]> = {
  llm: ['llm_upstream', 'llm_model', 'llm_api_key'], search: ['embedder_model', 'reranker_model'], documents: ['docling_url'],
};

const draftOf = (m: Models): Draft => ({
  llm_upstream: m.llm_upstream, llm_api_key: m.llm_api_key, llm_model: m.llm_model, embedder: m.embedder,
  playground_system: m.playground_system, playground_temperature: m.playground_temperature, playground_max_tokens: m.playground_max_tokens,
  playground_knowledge: m.playground_knowledge ?? true, playground_memory: m.playground_memory ?? true, playground_top_k: m.playground_top_k ?? 5,
  embedder_model: m.embedder_model, reranker: m.reranker, reranker_model: m.reranker_model, tokenizer: m.tokenizer,
  contextualizer: m.contextualizer, extractor: m.extractor, summarizer: m.summarizer, rewriter: m.rewriter,
  memory: m.memory, parsing: m.parsing, docling_url: m.docling_url, docling_ocr: m.docling_ocr,
});

export default function ModelsPage() {
  const view = useApi<Models>('/admin/console/models');
  const offered = useApi<PlaygroundInfo>('/admin/console/playground');  // the models the provider serves, to pick from
  const [d, setD] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [tab, setTab] = useTab(TABS);
  useEffect(() => { if (view.data) setD(draftOf(view.data)); }, [view.data]);

  const description = 'Models that index, search and answer.';
  if (!view.data || !d) {
    return <Page title="Models" description={description}>{view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : <Loading />}</Page>;
  }
  const m = view.data;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD({ ...d, [key]: value });
  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(m));
  const llm = !!d.llm_upstream && URL.test(d.llm_upstream);

  const problems: Partial<Record<keyof Draft, string>> = {};
  if (d.llm_upstream && !URL.test(d.llm_upstream)) problems.llm_upstream = 'An http(s) URL';
  if (d.llm_api_key && !SECRET_REF.test(d.llm_api_key)) problems.llm_api_key = 'An env:NAME reference, never the key';
  if (!d.llm_model.trim()) problems.llm_model = 'Name the model';
  if (d.embedder === 'custom' && !MODEL_ID.test(d.embedder_model ?? '')) problems.embedder_model = 'A model ID';
  if (d.reranker === 'custom' && !MODEL_ID.test(d.reranker_model ?? '')) problems.reranker_model = 'A model ID';
  if (d.parsing === 'docling-serve' && !URL.test(d.docling_url ?? '')) problems.docling_url = 'The docling-serve URL, such as http://docling:5001';
  const usesLlm = [d.contextualizer, d.extractor, d.summarizer, d.rewriter, d.memory].includes('llm');
  if (usesLlm && !llm) problems.llm_upstream = 'A step below uses the language model, so set a provider';
  const ready = Object.keys(problems).length === 0;
  const shown = (key: keyof Draft) => (tried || key === 'llm_upstream' ? problems[key] : undefined);

  const wrong = (t: string) => FIELDS[t].filter((key) => problems[key]).length;
  const tabs = TABS.map((t) => ({ ...t, label: tried && wrong(t.value) > 0
    ? <>{t.label}<Badge ml={8} size="sm" color="red" variant="light">{wrong(t.value)}</Badge></> : t.label }));
  const save = async () => {
    setTried(true);
    if (!ready) {
      const first = TABS.find((t) => wrong(t.value) > 0);
      if (first) setTab(first.value);
      return;
    }
    setSaving(true);
    const body = { ...d, llm_upstream: d.llm_upstream || null, llm_api_key: d.llm_api_key || (m.llm_api_key_set ? 'keep' : null),
      embedder_model: d.embedder === 'custom' ? d.embedder_model : null, reranker_model: d.reranker === 'custom' ? d.reranker_model : null };
    const saved = await notify(api<Models>('/admin/console/models', 'PUT', body),
      'Models saved');
    setSaving(false);
    if (saved) {
      view.reload();
      if (saved.reindexing) notify(Promise.resolve(), 'Spaces are re-indexing in the background');
    }
  };
  const choice = (key: keyof Draft, label: string, description: string, options: [string, string, boolean?][]) => (
    <SettingRow title={label} description={description}>
      <Select aria-label={label} value={String(d[key])} onChange={(v) => v && set(key, v as never)}
        data={options.map(([value, text, disabled]) => ({ value, label: text, disabled }))} />
    </SettingRow>
  );

  // Off, the marketplace's models smallest first, then a custom model by its ID
  const models = (listed: Listed[], off: string, custom: string): [string, string, boolean?][] => [
    ['off', off],
    ...listed.map((e): [string, string, boolean] => [e.key, `${e.title}, ${e.detail} (${e.mb} MB)`, !m.installed.onnx]),
    ['custom', m.installed.vector ? custom : `${custom.replace(/ \(.*/, '')} (needs the vector module)`, !m.installed.vector],
  ];

  return (
    <Page title="Models" description={description} tabs={<PageTabs id="models" tabs={tabs} value={tab} onChange={setTab} />}
      actions={<DirtyActions dirty={dirty} saving={saving} hint={tried && !ready ? 'Fix the fields marked in red.' : undefined} onSave={save} onDiscard={() => { setD(draftOf(m)); setTried(false); }} />}>
      {m.restart_needed && (
        <RestartBanner>
          The embedding model is now {m.embedder === 'off' ? 'off' : <b>{m.embedder_model ?? m.catalogue.embedders.find((e) => e.key === m.embedder)?.title ?? m.embedder}</b>}, but the
          gateway still runs {m.running_embedder ? <b>{m.running_embedder}</b> : 'without one'}. Restart to switch; spaces then re-embed.
        </RestartBanner>
      )}
      <TabPanel id="models" value={tab}>
        {tab === 'llm' && (
          <Section title="Language model" description="The model called, and how the Playground asks.">
            <SettingGroup title="Provider">
              <SettingRow title="Provider URL" description="Empty turns language model steps off.">
                <TextInput aria-label="Provider URL" placeholder="https://api.openai.com/v1"
                  error={shown('llm_upstream')} value={d.llm_upstream ?? ''} onChange={(e) => set('llm_upstream', e.currentTarget.value.trim() || null)} />
              </SettingRow>
              <SettingRow title="Model" required description={offered.data?.llm.error ?? 'Pick one the provider serves, or type one.'}>
                <Autocomplete aria-label="Model" placeholder="gpt-4o-mini" data={offered.data?.llm.models ?? []} limit={30}
                  error={shown('llm_model')} value={d.llm_model} onChange={(v) => set('llm_model', v)} />
              </SettingRow>
              <SettingRow title="API key" description={m.llm_api_key_set && !m.llm_api_key ? 'A key is set. Leave empty to keep it.' : 'The variable holding the key, as env:NAME.'}>
                <TextInput aria-label="API key" placeholder="env:OPENAI_API_KEY" error={shown('llm_api_key')}
                  value={d.llm_api_key ?? ''} onChange={(e) => set('llm_api_key', e.currentTarget.value.trim() || null)} />
              </SettingRow>
            </SettingGroup>
            <SettingGroup title="Playground">
              <SettingRow title="Instructions" description="Sent as the system message." stacked>
                <Textarea aria-label="Instructions" placeholder="You answer from the context only, and say when it is not enough" minRows={3} maxRows={8}
                  value={d.playground_system ?? ''} onChange={(e) => set('playground_system', e.currentTarget.value || null)} />
              </SettingRow>
              <SettingRow title="Temperature" description="Lower is steadier, higher is freer.">
                <NumberInput aria-label="Temperature" placeholder="Provider default" min={0} max={2} step={0.1}
                  value={d.playground_temperature ?? ''} onChange={(v) => set('playground_temperature', v === '' ? null : Number(v))} />
              </SettingRow>
              <SettingRow title="Max tokens" description="The longest answer the model writes.">
                <NumberInput aria-label="Max tokens" placeholder="Provider default" min={1} max={8192} suffix="tokens"
                  value={d.playground_max_tokens ?? ''} onChange={(v) => set('playground_max_tokens', v === '' ? null : Number(v))} />
              </SettingRow>
              <SettingRow title="Sources" description="Passages of context per question.">
                <Select aria-label="Sources" value={String(d.playground_top_k)}
                  onChange={(v) => v && set('playground_top_k', Number(v))} data={['3', '5', '10', '20'].map((n) => ({ value: n, label: n }))} />
              </SettingRow>
              <SettingRow title="Knowledge" description="Adds text from the agent's spaces.">
                <Inline><Switch aria-label="Knowledge" checked={d.playground_knowledge} onChange={(e) => set('playground_knowledge', e.currentTarget.checked)} /></Inline>
              </SettingRow>
              <SettingRow title="Memories" description="Adds what the agent remembers about the user.">
                <Inline><Switch aria-label="Memories" checked={d.playground_memory} onChange={(e) => set('playground_memory', e.currentTarget.checked)} /></Inline>
              </SettingRow>
            </SettingGroup>
          </Section>
        )}
        {tab === 'search' && (
          <Section title="Search and indexing" description="Matching and ranking. Indexing changes reindex everything.">
            <SettingGroup title="Search">
              {choice('embedder', 'Embedding model', m.installed.onnx ? 'Vector and hybrid search. Applies after a restart.' : 'Install the Small Models (onnx) module first.',
                models(m.catalogue.embedders, 'Off (keyword only)', 'Custom (sentence-transformers)'))}
              {d.embedder === 'custom' && (
                <SettingRow title="Embedding model ID" required description="A sentence-transformers ID or a cx train folder.">
                  <TextInput aria-label="Embedding model ID" placeholder="BAAI/bge-small-en-v1.5"
                    error={shown('embedder_model')} value={d.embedder_model ?? ''} onChange={(e) => set('embedder_model', e.currentTarget.value.trim())} />
                </SettingRow>
              )}
              {choice('reranker', 'Reranker', m.installed.onnx ? 'Re-orders top results. Slower, more precise.' : 'Install the Small Models (onnx) module first.',
                models(m.catalogue.rerankers, 'Off', 'Custom (cross-encoder)'))}
              {d.reranker === 'custom' && (
                <SettingRow title="Reranker model ID" required description="A cross-encoder ID.">
                  <TextInput aria-label="Reranker model ID" placeholder="BAAI/bge-reranker-base"
                    error={shown('reranker_model')} value={d.reranker_model ?? ''} onChange={(e) => set('reranker_model', e.currentTarget.value.trim())} />
                </SettingRow>
              )}
              {choice('tokenizer', 'Token counting', m.installed.tiktoken ? 'How token budgets are measured.' : 'Install tiktoken for exact counts.',
                [['chars', 'Approximate (4 chars per token)'], ['tiktoken', 'Exact (tiktoken, 2 MB)', !m.installed.tiktoken]])}
            </SettingGroup>
            <SettingGroup title="Indexing">
              {choice('contextualizer', 'Passage context', llm ? 'What each passage carries from its document.' : `${NEEDS_LLM} for written context.`,
                [['lead', 'Title and opening lines'], ['none', 'Nothing'], ['llm', 'LLM-written context', !llm]])}
              {choice('extractor', 'Graph', llm ? 'How related documents are linked.' : `${NEEDS_LLM} for entities.`,
                [['links', 'Links and front-matter'], ['llm', 'Plus LLM entities', !llm]])}
              {choice('summarizer', 'Summaries', llm ? 'An overview passage for long documents.' : `${NEEDS_LLM}.`,
                [['off', 'Off'], ['llm', 'LLM summary of long documents', !llm]])}
            </SettingGroup>
          </Section>
        )}
        {tab === 'documents' && (
          <Section title="Documents and memory" description="How files, follow-ups and memories are handled.">
            <SettingGroup title="Documents">
              {choice('parsing', 'Parsing', d.parsing === 'docling-serve' ? 'Docling as its own service, no PyTorch here.'
                : d.parsing === 'docling' ? 'Docling inside the gateway. Heavy (PyTorch).' : 'Text layer per page, no models.',
                [['built-in', m.installed.documents ? 'Built-in text (light)' : 'Built-in text (needs the documents module)'],
                  ['docling-serve', 'Docling server (layout, tables, OCR)'],
                  ['docling', 'Docling in the gateway', !m.installed.docling]])}
              {d.parsing === 'docling-serve' && (
                <SettingRow title="Docling server URL" required description="A docling-serve base URL.">
                  <TextInput aria-label="Docling server URL" placeholder="http://docling:5001"
                    error={tried ? problems.docling_url : undefined} value={d.docling_url ?? ''}
                    onChange={(e) => set('docling_url', e.currentTarget.value.trim() || null)} />
                </SettingRow>
              )}
              {d.parsing === 'docling-serve' && (
                <SettingRow title="Read scanned pages" description="OCR. Much slower, only for scans.">
                  <Inline><Switch aria-label="Read scanned pages" checked={d.docling_ocr} onChange={(e) => set('docling_ocr', e.currentTarget.checked)} /></Inline>
                </SettingRow>
              )}
            </SettingGroup>
            <SettingGroup title="Conversations">
              {choice('rewriter', 'Follow-up questions', llm ? 'How a short follow-up becomes a full query.' : `${NEEDS_LLM}.`,
                [['conversation', 'Built-in rewriting'], ['llm', 'LLM rewriting', !llm]])}
              {choice('memory', 'Memory', llm ? 'What agents remember from users.' : `${NEEDS_LLM}.`,
                [['verbatim', 'What users say, near-duplicates replaced'], ['llm', 'Facts an LLM extracts and updates', !llm]])}
            </SettingGroup>
          </Section>
        )}
      </TabPanel>
    </Page>
  );
}
