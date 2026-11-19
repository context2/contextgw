// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The models Context Gateway uses: the language model provider, search models, and the steps of indexing and
// conversation. Everything applies at once, except the embedding model, which takes effect after a restart.
import {
  Alert, Box, Button, Card, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
  Divider, MenuItem, Skeleton, Stack, TextField, Typography,
} from '@wso2/oxygen-ui';
import { Brain, RefreshCw, RotateCcw } from '@wso2/oxygen-ui-icons-react';
import { type ReactNode, useEffect, useState } from 'react';
import { api, useApi } from '../api';
import { IconTile, Page, useNotice } from '../ui';

interface Models {
  llm_upstream: string | null;
  llm_api_key: string | null; // its env reference, when the console set it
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
        {view.error ? <Alert severity="error">{view.error}</Alert> : <Skeleton variant="rounded" height={480} />}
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
      // the gateway may already be going down
    }
    await new Promise((r) => setTimeout(r, 1500));
    for (let i = 0; i < 120; i++) { // up to two minutes, for a model to download and load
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
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" startIcon={<RotateCcw size={14} />} disabled={saving} onClick={() => { setD(draftOf(m)); setTried(false); }}>
            Discard
          </Button>
          <Button variant="contained" disabled={saving} onClick={save}
            startIcon={saving ? <CircularProgress size={14} color="inherit" /> : undefined}>
            {saving ? 'Saving' : 'Save Changes'}
          </Button>
        </Stack>
      ) : undefined}>
      {m.restart_needed && (
        <Alert severity="warning" action={
          <Button size="small" variant="contained" startIcon={<RefreshCw size={14} />} onClick={() => setRestart('ask')}>
            Restart Gateway
          </Button>}>
          The embedding model is now {m.embedder === 'off' ? 'off' : <b>{m.embedder_model ?? DEFAULT_EMBEDDER}</b>}, but the
          gateway is still running {m.running_embedder ? <b>{m.running_embedder}</b> : 'without one'}. Restart it to switch; every
          space is then re-embedded.
        </Alert>
      )}

      <Section title="Language Model"
        text="An OpenAI-compatible provider. The steps below that say LLM use it, and so do text-to-SQL and the chat passthrough.">
        <Grid2>
          <TextField label="Provider URL" labelPlacement="top" optional fullWidth placeholder="e.g. https://api.openai.com/v1"
            value={d.llm_upstream ?? ''} onChange={(e) => set('llm_upstream', e.target.value.trim() || null)}
            error={!!shown('llm_upstream')} helperText={shown('llm_upstream') ?? 'Empty turns LLM-backed steps off.'} />
          <TextField label="Model" labelPlacement="top" fullWidth placeholder="e.g. gpt-4o-mini" value={d.llm_model}
            onChange={(e) => set('llm_model', e.target.value)} error={!!shown('llm_model')}
            helperText={shown('llm_model') ?? 'The model name the provider expects.'} />
          <TextField label="API Key" labelPlacement="top" optional fullWidth placeholder="e.g. env:OPENAI_API_KEY"
            value={d.llm_api_key ?? ''} onChange={(e) => set('llm_api_key', e.target.value.trim() || null)}
            error={!!shown('llm_api_key')}
            helperText={shown('llm_api_key') ?? (m.llm_api_key_set && !m.llm_api_key
              ? 'A key is set. Leave this empty to keep it, or name a variable to replace it.'
              : 'The environment variable that holds the key, as env:NAME.')} />
        </Grid2>
      </Section>

      <Section title="Search" text="How passages are matched to a question, and how results are sized.">
        <Grid2>
          <Choice label="Embedding Model" value={d.embedder} onChange={(v) => set('embedder', v as Draft['embedder'])}
            help={m.installed.vector ? 'Vector and hybrid search. Off means keyword search only. Changes after a restart.'
              : 'Install the vector module to use embedding models.'}
            options={[['off', 'Off · Keyword search only'], ['default', `Default · ${DEFAULT_EMBEDDER.split('/')[1]}`, !m.installed.vector],
              ['custom', 'Custom model', !m.installed.vector]]} />
          {d.embedder === 'custom' && (
            <TextField label="Embedding Model ID" labelPlacement="top" fullWidth placeholder="e.g. BAAI/bge-small-en-v1.5"
              value={d.embedder_model ?? ''} onChange={(e) => set('embedder_model', e.target.value.trim())}
              error={!!shown('embedder_model')} helperText={shown('embedder_model') ?? 'A sentence-transformers model id, or a folder from cx train.'} />
          )}
          <Choice label="Reranker" value={d.reranker} onChange={(v) => set('reranker', v as Draft['reranker'])}
            help={m.installed.vector ? 'Re-orders the top results for sharper ranking. Slower, more precise.'
              : 'Install the vector module to use a reranker.'}
            options={[['off', 'Off'], ['default', `Default · ${DEFAULT_RERANKER.split('/')[1]}`, !m.installed.vector],
              ['custom', 'Custom model', !m.installed.vector]]} />
          {d.reranker === 'custom' && (
            <TextField label="Reranker Model ID" labelPlacement="top" fullWidth placeholder="e.g. BAAI/bge-reranker-base"
              value={d.reranker_model ?? ''} onChange={(e) => set('reranker_model', e.target.value.trim())}
              error={!!shown('reranker_model')} helperText={shown('reranker_model') ?? 'A cross-encoder model id.'} />
          )}
          <Choice label="Token Counting" value={d.tokenizer} onChange={(v) => set('tokenizer', v as Draft['tokenizer'])}
            help={m.installed.tiktoken ? 'How token budgets are measured.' : 'Install the tiktoken module for exact counts.'}
            options={[['chars', 'Approximate · Four characters per token'], ['tiktoken', 'Exact · OpenAI tokenizer', !m.installed.tiktoken]]} />
        </Grid2>
      </Section>

      <Section title="Indexing" text="What is added to documents as they are indexed. A change re-indexes every space in the background.">
        <Grid2>
          <Choice label="Passage Context" value={d.contextualizer} onChange={(v) => set('contextualizer', v as Draft['contextualizer'])}
            help={!llm ? 'LLM-written context needs the language model provider.' : 'What each passage carries from its document.'}
            options={[['lead', 'Title and opening lines'], ['none', 'Nothing'], ['llm', 'LLM-written context', !llm]]} />
          <Choice label="Knowledge Graph" value={d.extractor} onChange={(v) => set('extractor', v as Draft['extractor'])}
            help={!llm ? 'LLM entities need the language model provider.' : 'How related documents are linked.'}
            options={[['links', 'Links and front-matter'], ['llm', 'Plus entities an LLM finds', !llm]]} />
          <Choice label="Summaries" value={d.summarizer} onChange={(v) => set('summarizer', v as Draft['summarizer'])}
            help={!llm ? needsLlm : 'An overview passage for long documents, so broad questions find them.'}
            options={[['off', 'Off'], ['llm', 'LLM summary of long documents', !llm]]} />
        </Grid2>
      </Section>

      <Section title="Conversations" text="How agents' follow-up questions and memories are handled.">
        <Grid2>
          <Choice label="Follow-up Questions" value={d.rewriter} onChange={(v) => set('rewriter', v as Draft['rewriter'])}
            help={!llm ? needsLlm : 'How "and for staging?" becomes a full search query.'}
            options={[['conversation', 'Built-in rewriting'], ['llm', 'LLM rewriting', !llm]]} />
          <Choice label="Memory" value={d.memory} onChange={(v) => set('memory', v as Draft['memory'])}
            help={!llm ? needsLlm : 'What an agent remembers from what users tell it.'}
            options={[['verbatim', 'What users say, near-duplicates replaced'], ['llm', 'Facts an LLM extracts and updates', !llm]]} />
        </Grid2>
      </Section>

      <Dialog open={restart !== null} onClose={() => restart === 'ask' && setRestart(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{restart === 'waiting' ? 'Restarting the Gateway' : 'Restart the Gateway?'}</DialogTitle>
        <DialogContent>
          {restart === 'waiting' ? (
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
              <CircularProgress size={20} />
              <DialogContentText>Waiting for it to come back. A new model may take a minute to download.</DialogContentText>
            </Stack>
          ) : (
            <DialogContentText>
              Agents get errors for a few seconds while it restarts. It then uses the new embedding model and
              re-embeds every space in the background.
            </DialogContentText>
          )}
        </DialogContent>
        {restart === 'ask' && (
          <DialogActions>
            <Button variant="outlined" onClick={() => setRestart(null)}>Cancel</Button>
            <Button variant="contained" onClick={restartNow}>Restart</Button>
          </DialogActions>
        )}
      </Dialog>
      {element}
    </Page>
  );
}

function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <Card variant="outlined">
      <Stack direction="row" spacing={2} sx={{ p: 3, pb: 2, alignItems: 'flex-start' }}>
        <IconTile size={36}><Brain size={18} /></IconTile>
        <Box>
          <Typography variant="h6" component="h2">{title}</Typography>
          <Typography variant="body2" color="text.secondary">{text}</Typography>
        </Box>
      </Stack>
      <Divider />
      <Box sx={{ p: 3 }}>{children}</Box>
    </Card>
  );
}

function Grid2({ children }: { children: ReactNode }) {
  return <Box sx={{ display: 'grid', gap: 2.5, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>{children}</Box>;
}

/** A select whose options can be unavailable, saying why in its help text. */
function Choice({ label, value, onChange, options, help }: {
  label: string; value: string; onChange: (v: string) => void; options: [string, string, boolean?][]; help: string;
}) {
  return (
    <TextField select label={label} labelPlacement="top" fullWidth value={value} onChange={(e) => onChange(e.target.value)}
      helperText={help}>
      {options.map(([v, text, disabled]) => <MenuItem key={v} value={v} disabled={disabled}>{text}</MenuItem>)}
    </TextField>
  );
}
