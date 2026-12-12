import React from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import { usePluginData } from '@docusaurus/useGlobalData';
import { AsciiField } from '@site/src/components/Ascii';
import PluginIcon from '@site/src/components/PluginIcon';
import { plugins } from '@site/src/data/plugins';
import styles from './index.module.css';

const STEPS = [
  ['Install', 'Run the gateway with Docker or from source.', '/docs/installation/overview', 'files'],
  ['Create a space', 'Point it at documents and say who may read them.', '/docs/get-started/first-space', 'upload'],
  ['Connect an agent', 'Over MCP, REST, A2A or your AI gateway.', '/docs/get-started/connect-an-agent', 'mcp'],
];
const ICONS = { 'get-started': 'upload', concepts: 'links', guides: 'files', operate: 'safety-classifier', build: 'chip-kit', reference: 'markup-sanitizer' };
const FEATURED = ['store-postgres', 'connector-github', 'connector-confluence', 'connector-slack', 'connector-notion', 'connector-jira'];

export default function Home() {
  const { sections } = usePluginData('docs-index');
  return (
    <Layout title="Context Gateway" description="Documentation for CXT2 Context Gateway: permission-aware, cited and guardrailed context for AI agents.">
      <header className={styles.hero}>
        <div className="container">
          <span className="eyebrow">[ documentation ]</span>
          <h1>Context Gateway</h1>
          <p>Give your agents cited, guardrailed context, and only what the caller may read.</p>
          <div className={styles.actions}>
            <Link className="button button--primary button--lg" to="/docs/get-started/quickstart">Quickstart</Link>
            <Link className="button button--secondary button--lg" to="/docs/concepts">How it works</Link>
          </div>
        </div>
        <AsciiField className={styles.field} cols={150} rows={9} variant="wave" fps={12} />
      </header>

      <main className={`container ${styles.main}`}>
        <ol className={styles.steps}>
          {STEPS.map(([title, body, to, icon], i) => (
            <li key={title} className="cx-card">
              <PluginIcon name={icon} size={40} />
              <div>
                <small>Step {i + 1}</small>
                <h2><Link to={to}>{title}</Link></h2>
                <p>{body}</p>
              </div>
            </li>
          ))}
        </ol>

        <AsciiField className="ascii-rule" cols={200} rows={1} variant="scan" fps={14} />
        <h2 className={styles.heading}>Browse by topic</h2>
        <ul className={styles.topics}>
          {sections.map((s) => (
            <li key={s.key} className="cx-card">
              <PluginIcon name={ICONS[s.key]} size={36} />
              <div>
                <h3><Link to={s.to}>{s.title}</Link></h3>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ul>

        <AsciiField className="ascii-rule" cols={200} rows={1} variant="flow" fps={14} />
        <section className={styles.market}>
          <div>
            <h2>Marketplace</h2>
            <p>{plugins.length} stores, connectors, parsers, guardrails and models.</p>
            <Link to="/marketplace">Browse all</Link>
          </div>
          <ul>
            {FEATURED.map((slug) => plugins.find((p) => p.slug === slug)).filter(Boolean).map((p) => (
              <li key={p.slug}><Link className="cx-card" to={`/marketplace/${p.slug}`}><PluginIcon name={p.name} kind={p.kind} size={28} />{p.title}</Link></li>
            ))}
          </ul>
        </section>
      </main>
    </Layout>
  );
}
