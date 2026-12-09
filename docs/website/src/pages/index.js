import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import useBaseUrl from '@docusaurus/useBaseUrl';
import { useHistory } from '@docusaurus/router';
import { usePluginData } from '@docusaurus/useGlobalData';
import PluginIcon from '@site/src/components/PluginIcon';
import { plugins } from '@site/src/data/plugins';
import styles from './index.module.css';

const STEPS = [
  ['Install', 'Run the gateway with Docker or from source.', '/docs/installation/overview', 'files'],
  ['Create a space', 'Point it at documents and say who may read them.', '/docs/get-started/first-space', 'upload'],
  ['Connect an agent', 'Over MCP, REST, A2A or your AI gateway.', '/docs/get-started/connect-an-agent', 'mcp'],
];
const ICONS = { 'get-started': 'upload', concepts: 'links', guides: 'files', operate: 'safety-classifier', build: 'chip-kit', reference: 'markup-sanitizer' };
const FEATURED = ['store-postgres', 'connector-github', 'connector-confluence', 'connector-slack', 'connector-notion', 'connector-jira', 'store-qdrant', 'policy-opa'];

export default function Home() {
  const { sections } = usePluginData('docs-index');
  const [query, setQuery] = useState('');
  const history = useHistory();
  const search = useBaseUrl('/search');
  const text = query.trim().toLowerCase();
  const hits = (title) => title.toLowerCase().includes(text);
  const shown = sections
    .map((s) => ({ ...s, groups: s.groups.map((g) => ({ ...g, pages: g.pages.filter((p) => !text || hits(p.title) || hits(g.label || '') || hits(s.title)) })).filter((g) => g.pages.length) }))
    .filter((s) => s.groups.length);
  const total = sections.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.pages.length, 0), 0);
  const submit = (e) => {
    e.preventDefault();
    if (text) history.push(`${search}?q=${encodeURIComponent(query.trim())}`);
  };
  return (
    <Layout title="CXT2 Context Gateway" description="Documentation for CXT2 Context Gateway: permission-aware, cited and guardrailed context for AI agents.">
      <header className={styles.hero}>
        <div className="container">
          <h1>Context Gateway documentation</h1>
          <p>Give your agents cited, guardrailed context, and only what the caller may read.</p>
          <form className={styles.search} role="search" onSubmit={submit}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Filter ${total} pages, or press Enter to search their text`}
              aria-label="Filter documentation pages" />
          </form>
        </div>
      </header>

      <main className={`container ${styles.main}`}>
        {!text && (
          <ol className={styles.steps}>
            {STEPS.map(([title, body, to, icon], i) => (
              <li key={title} className="cx-card">
                <PluginIcon name={icon} size={44} />
                <div>
                  <small>Step {i + 1}</small>
                  <h2><Link to={to}>{title}</Link></h2>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ol>
        )}

        <div className={styles.index}>
          {shown.map((s) => (
            <section key={s.key} className={styles.section} aria-labelledby={`s-${s.key}`}>
              <header>
                <PluginIcon name={ICONS[s.key]} size={40} />
                <div>
                  <h2 id={`s-${s.key}`}><Link to={s.to}>{s.title}</Link></h2>
                  <p>{s.text}</p>
                </div>
              </header>
              <div className={styles.groups}>
                {s.groups.map((g) => (
                  <div key={g.label || s.key}>
                    {g.label && <h3>{g.label}</h3>}
                    <ul>{g.pages.map((p) => <li key={p.to}><Link to={p.to}>{p.title}</Link></li>)}</ul>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
        {shown.length === 0 && <p className={styles.none}>No page title matches. Press Enter to search the text of every page.</p>}

        {!text && (
          <section className={styles.market}>
            <div>
              <h2>Marketplace</h2>
              <p>{plugins.length} stores, connectors, parsers, guardrails and models.</p>
              <Link to="/marketplace">Browse all →</Link>
            </div>
            <ul>
              {FEATURED.map((slug) => plugins.find((p) => p.slug === slug)).filter(Boolean).map((p) => (
                <li key={p.slug}><Link className="cx-card" to={`/marketplace/${p.slug}`}><PluginIcon name={p.name} kind={p.kind} size={32} />{p.title}</Link></li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </Layout>
  );
}
