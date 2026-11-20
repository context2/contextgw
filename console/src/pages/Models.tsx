// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Divider, Form, Grid, Input, Modal, Select, Skeleton, Spin, Typography,
} from '@arco-design/web-react';
import { Brain, Layers, MessageSquare, RefreshCw, RotateCcw, Search, Sparkles } from '../icons';
import { Children, type ReactNode, isValidElement, useEffect, useState } from 'react';
import { api, useApi } from '../api';
import { IconTile, Page, useNotice } from '../ui';

interface Models {
  llm_upstream: string | null;
  llm_api_key: string | null;
  llm_api_key_set: boolean;
  llm_model: string;
  embedder: 'off' | 'default' | 'custom';
  embedder_model: string | null;
  reranker: 'off' | 'default' | 'custom';
  reranker_model: string | null;
  tokenizer: 'chars' | 'tiktoken';
  contextualizer: 'lead' | 'none' | 'llm';
  extractor: 'links' | 'llm';
  summarizer: 'off' | 'llm';
  rewriter: 'conversation' | 'llm';
  memory: 'verbatim' | 'llm';
  running_embedder: string | null;
  restart_needed: boolean;
  installed: { vector: boolean; tiktoken: boolean };
  reindexing?: boolean;
}
type Draft = Omit<Models, 'llm_api_key_set' | 'running_embedder' | 'restart_needed' | 'installed' | 'reindexing'>;

const SECRET_REF = /^env:[A-Za-z_][A-Za-z0-9_]*$/;
const URL = /^https?:\/\/\S+$/;
const MODEL_ID = /^[\w.\-/]{1,200}$/;
const DEFAULT_EMBEDDER = 'sentence-transformers/all-MiniLM-L6-v2';
const DEFAULT_RERANKER = 'cross-encoder/ms-marco-MiniLM-L-6-v2';

const draftOf = (m: Models): Draft => ({
  llm_upstream: m.llm_upstream, llm_api_key: m.llm_api_key, llm_model: m.llm_model, embedder: m.embedder,
  embedder_model: m.embedder_model, reranker: m.reranker, reranker_model: m.reranker_model, tokenizer: m.tokenizer,
  contextualizer: m.contextualizer, extractor: m.extractor, summarizer: m.summarizer, rewriter: m.rewriter,
  memory: m.memory,
});

export default function ModelsPage() {
  const view = useApi<Models>('/admin/console/models');
  const [d, setD] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [restart, setRestart] = useState<'ask' | 'waiting' | null>(null);
  const { notify, element } = useNotice();
  useEffect(() => { if (view.data) setD(draftOf(view.data)); }, [view.data]);

  if (!view.data || !d) {
    return (
      <Page title="Models" icon={<Brain size={22} />} description="The models Context Gateway uses to index, search and answer.">
        {view.error ? <Alert type="error" content={view.error} /> : <Card bordered><Skeleton animation text={{ rows: 10 }} /></Card>}
      </Page>
    );
  }
  const m = view.data;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD({ ...d, [key]: value });
  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(m));
  const llm = !!d.llm_upstream && URL.test(d.llm_upstream);
  const needsLlm = 'Set the language model provider first.';

  const problems: Partial<Record<keyof Draft, string>> = {};
  if (d.llm_upstream && !URL.test(d.llm_upstream)) problems.llm_upstream = 'An http(s) URL, such as https://api.openai.com/v1.';
  if (d.llm_api_key && !SECRET_REF.test(d.llm_api_key)) problems.llm_api_key = 'An env:NAME reference, never the key itself.';
  if (!d.llm_model.trim()) problems.llm_model = 'Name the model.';
  if (d.embedder === 'custom' && !MODEL_ID.test(d.embedder_model ?? '')) problems.embedder_model = 'A model id, such as BAAI/bge-small-en-v1.5.';
  if (d.reranker === 'custom' && !MODEL_ID.test(d.reranker_model ?? '')) problems.reranker_model = 'A model id, such as BAAI/bge-reranker-base.';
  const usesLlm = [d.contextualizer, d.extractor, d.summarizer, d.rewriter, d.memory].includes('llm');
  if (usesLlm && !llm) problems.llm_upstream = 'A step below uses the language model, so it needs a provider.';
  const ready = Object.keys(problems).length === 0;
  const shown = (key: keyof Draft) => (tried || key === 'llm_upstream' ? problems[key] : undefined);

  const save = async () => {
    setTried(true);
    if (!ready) return;
    setSaving(true);
    const body = { ...d, llm_upstream: d.llm_upstream || null, llm_api_key: d.llm_api_key || (m.llm_api_key_set ? 'keep' : null),
      embedder_model: d.embedder === 'custom' ? d.embedder_model : null, reranker_model: d.reranker === 'custom' ? d.reranker_model : null };
    const saved = await notify(api<Models>('/admin/console/models', 'PUT', body), 'Models saved');
    setSaving(false);
    if (saved) {
      view.reload();
      if (saved.reindexing) notify(Promise.resolve(), 'Models saved. Spaces are re-indexing in the background.');
    }
  };
  const restartNow = async () => {
    setRestart('waiting');
    try {
      await api('/admin/console/restart', 'POST');
    } catch {
    }
    await new Promise((r) => setTimeout(r, 1500));
    for (let i = 0; i < 120; i++) {
      const up = await fetch('/cx/v1/health').then((r) => r.ok).catch(() => false);
      if (up) {
        window.location.reload();
        return;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    setRestart(null);
    notify(Promise.reject(new Error('The gateway did not come back within two minutes. Check its logs.')), '');
  };

  return (
    <Page title="Models" icon={<Brain size={22} />}
      description="The models Context Gateway uses to index, search and answer. Changes apply at once, except the embedding model, which changes after a restart."
      actions={dirty ? (
        <>
          <Button type="secondary" icon={<RotateCcw size={14} />} disabled={saving} onClick={() => { setD(draftOf(m)); setTried(false); }}>
            Discard
          </Button>
          <Button type="primary" loading={saving} onClick={save}>
            {saving ? 'Saving' : 'Save Changes'}
          </Button>
        </>
      ) : undefined}>
      {m.restart_needed && (
        <Alert type="warning" action={
          <Button size="small" type="primary" icon={<RefreshCw size={14} />} onClick={() => setRestart('ask')}>
            Restart Gateway
          </Button>} content={<>
          The embedding model is now {m.embedder === 'off' ? 'off' : <b>{m.embedder_model ?? DEFAULT_EMBEDDER}</b>}, but the
          gateway is still running {m.running_embedder ? <b>{m.running_embedder}</b> : 'without one'}. Restart it to switch; every
          space is then re-embedded.
        </>} />
      )}

      <Section title="Language Model" icon={<Sparkles size={20} />}
        text="An OpenAI-compatible provider. The steps below that say LLM use it, and so do text-to-SQL and the chat passthrough.">
        <Grid2>
          <Field label="Provider URL" optional error={shown('llm_upstream')} help="Empty turns LLM-backed steps off.">
            <Input aria-label="Provider URL" placeholder="e.g. https://api.openai.com/v1"
              value={d.llm_upstream ?? ''} onChange={(v) => set('llm_upstream', v.trim() || null)} />
          </Field>
          <Field label="Model" error={shown('llm_model')} help="The model name the provider expects.">
            <Input aria-label="Model" placeholder="e.g. gpt-4o-mini" value={d.llm_model}
              onChange={(v) => set('llm_model', v)} />
          </Field>
          <Field label="API Key" optional error={shown('llm_api_key')}
            help={m.llm_api_key_set && !m.llm_api_key
              ? 'A key is set. Leave this empty to keep it, or name a variable to replace it.'
              : 'The environment variable that holds the key, as env:NAME.'}>
            <Input aria-label="API Key" placeholder="e.g. env:OPENAI_API_KEY"
              value={d.llm_api_key ?? ''} onChange={(v) => set('llm_api_key', v.trim() || null)} />
          </Field>
        </Grid2>
      </Section>

      <Section title="Search" icon={<Search size={20} />} text="How passages are matched to a question, and how results are sized.">
        <Grid2>
          <Choice label="Embedding Model" value={d.embedder} onChange={(v) => set('embedder', v as Draft['embedder'])}
            help={m.installed.vector ? 'Vector and hybrid search. Off means keyword search only. Changes after a restart.'
              : 'Install the vector module to use embedding models.'}
            options={[['off', 'Off (keyword search only)'], ['default', `Default (${DEFAULT_EMBEDDER.split('/')[1]})`, !m.installed.vector],
              ['custom', 'Custom model', !m.installed.vector]]} />
          {d.embedder === 'custom' && (
            <Field label="Embedding Model ID" error={shown('embedder_model')}
              help="A sentence-transformers model id, or a folder from cx train.">
              <Input aria-label="Embedding Model ID" placeholder="e.g. BAAI/bge-small-en-v1.5"
                value={d.embedder_model ?? ''} onChange={(v) => set('embedder_model', v.trim())} />
            </Field>
          )}
          <Choice label="Reranker" value={d.reranker} onChange={(v) => set('reranker', v as Draft['reranker'])}
            help={m.installed.vector ? 'Re-orders the top results for sharper ranking. Slower, more precise.'
              : 'Install the vector module to use a reranker.'}
            options={[['off', 'Off'], ['default', `Default (${DEFAULT_RERANKER.split('/')[1]})`, !m.installed.vector],
              ['custom', 'Custom model', !m.installed.vector]]} />
          {d.reranker === 'custom' && (
            <Field label="Reranker Model ID" error={shown('reranker_model')} help="A cross-encoder model id.">
              <Input aria-label="Reranker Model ID" placeholder="e.g. BAAI/bge-reranker-base"
                value={d.reranker_model ?? ''} onChange={(v) => set('reranker_model', v.trim())} />
            </Field>
          )}
          <Choice label="Token Counting" value={d.tokenizer} onChange={(v) => set('tokenizer', v as Draft['tokenizer'])}
            help={m.installed.tiktoken ? 'How token budgets are measured.' : 'Install the tiktoken module for exact counts.'}
            options={[['chars', 'Approximate (four characters per token)'], ['tiktoken', 'Exact (OpenAI tokenizer)', !m.installed.tiktoken]]} />
        </Grid2>
      </Section>

      <Section title="Indexing" icon={<Layers size={20} />} text="What is added to documents as they are indexed. A change re-indexes every space in the background.">
        <Grid2>
          <Choice label="Passage Context" value={d.contextualizer} onChange={(v) => set('contextualizer', v as Draft['contextualizer'])}
            help={!llm ? 'LLM-written context needs the language model provider.' : 'What each passage carries from its document.'}
            options={[['lead', 'Title and opening lines'], ['none', 'Nothing'], ['llm', 'LLM-written context', !llm]]} />
          <Choice label="Graph" value={d.extractor} onChange={(v) => set('extractor', v as Draft['extractor'])}
            help={!llm ? 'LLM entities need the language model provider.' : 'How related documents are linked.'}
            options={[['links', 'Links and front-matter'], ['llm', 'Plus entities an LLM finds', !llm]]} />
          <Choice label="Summaries" value={d.summarizer} onChange={(v) => set('summarizer', v as Draft['summarizer'])}
            help={!llm ? needsLlm : 'An overview passage for long documents, so broad questions find them.'}
            options={[['off', 'Off'], ['llm', 'LLM summary of long documents', !llm]]} />
        </Grid2>
      </Section>

      <Section title="Conversations" icon={<MessageSquare size={20} />} text="How agents' follow-up questions and memories are handled.">
        <Grid2>
          <Choice label="Follow-up Questions" value={d.rewriter} onChange={(v) => set('rewriter', v as Draft['rewriter'])}
            help={!llm ? needsLlm : 'How "and for staging?" becomes a full search query.'}
            options={[['conversation', 'Built-in rewriting'], ['llm', 'LLM rewriting', !llm]]} />
          <Choice label="Memory" value={d.memory} onChange={(v) => set('memory', v as Draft['memory'])}
            help={!llm ? needsLlm : 'What an agent remembers from what users tell it.'}
            options={[['verbatim', 'What users say, near-duplicates replaced'], ['llm', 'Facts an LLM extracts and updates', !llm]]} />
        </Grid2>
      </Section>

      <Modal visible={restart !== null} title={restart === 'waiting' ? 'Restarting the Gateway' : 'Restart the Gateway?'}
        onCancel={() => restart === 'ask' && setRestart(null)} closable={restart === 'ask'} maskClosable={restart === 'ask'}
        style={{ width: 444, maxWidth: 'calc(100vw - 32px)' }}
        footer={restart === 'ask' ? (
          <>
            <Button type="secondary" onClick={() => setRestart(null)}>Cancel</Button>
            <Button type="primary" onClick={restartNow}>Restart</Button>
          </>
        ) : null}>
        {restart === 'waiting' ? (
          <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <Spin size={20} />
            <Typography.Text type="secondary">Waiting for it to come back. A new model may take a minute to download.</Typography.Text>
          </div>
        ) : (
          <Typography.Text type="secondary">
            Agents get errors for a few seconds while it restarts. It then uses the new embedding model and
            re-embeds every space in the background.
          </Typography.Text>
        )}
      </Modal>
      {element}
    </Page>
  );
}

function Section({ title, text, icon, children }: { title: string; text: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Card bordered bodyStyle={{ padding: 0 }}>
      <div style={{ display: 'flex', gap: 16, padding: '24px 24px 16px', alignItems: 'flex-start' }}>
        <IconTile size={40}>{icon}</IconTile>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.5, color: 'var(--color-text-1)' }}>{title}</h2>
          <Typography.Text type="secondary">{text}</Typography.Text>
        </div>
      </div>
      <Divider style={{ margin: 0 }} />
      <div style={{ padding: 24 }}>{children}</div>
    </Card>
  );
}

function Grid2({ children }: { children: ReactNode }) {
  return (
    <Form layout="vertical" onSubmit={() => undefined}>
      <Grid.Row gutter={[20, 20]} align="start">
        {Children.toArray(children).filter(isValidElement).map((child) => (
          <Grid.Col key={child.key} xs={24} md={12}>{child}</Grid.Col>
        ))}
      </Grid.Row>
    </Form>
  );
}

function Field({ label, optional, help, error, children }: {
  label: string; optional?: boolean; help: string; error?: string; children: ReactNode;
}) {
  return (
    <Form.Item style={{ marginBottom: 0 }} validateStatus={error ? 'error' : undefined} help={error}
      extra={error ? undefined : help}
      label={<>{label}{optional && <span style={{ color: 'var(--color-text-3)', fontWeight: 400 }}> (optional)</span>}</>}>
      {children}
    </Form.Item>
  );
}

function Choice({ label, value, onChange, options, help }: {
  label: string; value: string; onChange: (v: string) => void; options: [string, string, boolean?][]; help: string;
}) {
  return (
    <Field label={label} help={help}>
      <Select aria-label={label} value={value} onChange={(v: string) => onChange(v)}>
        {options.map(([v, text, disabled]) => <Select.Option key={v} value={v} disabled={disabled}>{text}</Select.Option>)}
      </Select>
    </Field>
  );
}
