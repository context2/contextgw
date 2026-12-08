import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import CodeBlock from '@theme/CodeBlock';
import catalog from '@site/src/data/catalog.json';
import PluginIcon from '@site/src/components/PluginIcon';
import styles from './connectors.module.css';

// Categories match the console's Marketplace page.
const CATEGORIES = {
  Platform: ['store', 'events'],
  Connectors: ['connector'],
  Processing: ['parser', 'chunker', 'contextualizer', 'summarizer', 'extractor'],
  Guardrails: ['guardrail', 'policy', 'limits'],
  Models: ['embedder', 'reranker', 'tokenizer', 'rewriter', 'memory', 'analyzer'],
  Extensions: ['telemetry', 'quality', 'conformance'],
};

const SPELLING = {
  llm: 'LLM', pii: 'PII', onnx: 'ONNX', csv: 'CSV', pdf: 'PDF', docx: 'DOCX', html: 'HTML', json: 'JSON', opa: 'OPA',
  nats: 'NATS', sqlite: 'SQLite', postgres: 'PostgreSQL', qdrant: 'Qdrant', github: 'GitHub', gitlab: 'GitLab',
  openai: 'OpenAI', otel: 'OpenTelemetry', tiktoken: 'tiktoken', servicenow: 'ServiceNow', sharepoint: 'SharePoint',
  s3: 'S3', google: 'Google', drive: 'Drive', jira: 'Jira',
};
const title = (name) => name.split('-')
  .map((word, i) => SPELLING[word] || (i ? word : word.replace(/^\w/, (c) => c.toUpperCase())))
  .join(' ');
const ORDER = Object.values(CATEGORIES).flat();
const PARTS = [...catalog.parts].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

export default function Marketplace() {
  const [view, setView] = useState('All');
  const [query, setQuery] = useState('');
  const matches = (...text) => text.join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const parts = PARTS.filter((p) => (view === 'All' || CATEGORIES[view]?.includes(p.kind))
    && matches(p.name, title(p.name), p.kind, p.description));
  const modules = catalog.modules.filter((m) => matches(m.name, m.title, m.description));
  const shown = view === 'Modules' ? modules.length : parts.length;

  return (
    <Layout title="Marketplace" description="Every store, connector, parser, guardrail, model and optional module in Context Gateway.">
      <main className={`container ${styles.page}`}>
        <h1>Marketplace</h1>
        <p className={styles.lead}>
          {catalog.parts.length} parts you can choose in <code>cx.yaml</code> or the console, and {catalog.modules.length}{' '}
          optional modules that add the ones needing extra packages.
        </p>
        <input className={styles.search} type="search" placeholder="Search the marketplace" aria-label="Search the marketplace"
          value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className={styles.filters} role="group" aria-label="Category">
          {['All', ...Object.keys(CATEGORIES), 'Modules'].map((c) => (
            <button key={c} type="button" aria-pressed={c === view} onClick={() => setView(c)}>{c}</button>
          ))}
        </div>
        <ul className={styles.grid}>
          {view === 'Modules' ? modules.map((m) => (
            <li key={m.name} className="cx-card">
              <div className={styles.head}><PluginIcon name={m.name} kind="connector" /><h2>{m.title}</h2></div>
              <span className={styles.badge}>Version {m.version}</span>
              <p>{m.description}</p>
              <div className={styles.footer}>
                <CodeBlock language="bash">{`pip install -e ".[${m.name}]"`}</CodeBlock>
              </div>
            </li>
          )) : parts.map((p) => (
            <li key={`${p.kind}/${p.name}`} className="cx-card">
              <div className={styles.head}><PluginIcon name={p.name} kind={p.kind} /><h2>{title(p.name)}</h2></div>
              <span className={styles.badge}>{title(p.kind)}</span>
              <p>{p.description}</p>
              <div className={styles.footer}>
                <small className={styles.note}>{p.module ? `Needs the ${p.module} module` : 'Built in'}</small>
              </div>
            </li>
          ))}
        </ul>
        {shown === 0 && <p className={styles.note}>Nothing matches your search.</p>}
        <p>
          Console installs are off by default. See <Link to="/docs/installation/optional-modules">optional modules</Link> to
          turn them on or to publish your own marketplace.
        </p>
      </main>
    </Layout>
  );
}
