import React from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import { usePluginData } from '@docusaurus/useGlobalData';
import { PiDatabase, PiLinkSimple, PiLock, PiPlugsConnected, PiQuotes, PiShieldCheck } from 'react-icons/pi';
import { AsciiField } from '@site/src/components/Ascii';
import PluginIcon from '@site/src/components/PluginIcon';
import { plugins } from '@site/src/data/plugins';
import styles from './index.module.css';

const FEATURES = [
  [PiLock, 'Permission-aware by default', 'Every read is filtered by the caller\'s grants before anything is ranked, so a document a caller may not read never changes a result.', '/docs/core-concepts/identity-and-access'],
  [PiQuotes, 'Cited answers', 'Each result carries its source, so an agent can quote it and a person can check it.', '/docs/core-concepts/retrieval'],
  [PiShieldCheck, 'Guardrails', 'Secrets, prompt injection and PII are flagged or redacted before content leaves the gateway.', '/docs/core-concepts/guardrails'],
  [PiLinkSimple, 'A tamper-evident audit log', 'One hash-chained record per request, with retention you control.', '/docs/administrator/observability'],
  [PiPlugsConnected, 'MCP, REST and A2A', 'One context object behind every protocol, for agents and AI gateways alike.', '/docs/userguide/mcp'],
  [PiDatabase, 'PostgreSQL with pgvector', 'Content, grants and vectors in one database you already run, on Neon, RDS or your own host.', '/docs/administrator/storage'],
];
const STEPS = [
  ['Install', 'Run the gateway with Docker, Kubernetes or from source.', '/docs/installation/overview'],
  ['Create a space', 'Point it at documents and say who may read them.', '/docs/get-started/first-space'],
  ['Connect an agent', 'Over MCP, REST, A2A or your AI gateway.', '/docs/get-started/connect-an-agent'],
];
const ICONS = { 'get-started': 'upload', concepts: 'links', guides: 'files', operate: 'safety-classifier', build: 'chip-kit', reference: 'markup-sanitizer' };
const FEATURED = ['store-postgres', 'connector-github', 'connector-confluence', 'connector-slack', 'connector-notion', 'connector-jira', 'connector-sharepoint', 'connector-google-drive'];

function More({ to, children }) {
  return <Link className={styles.more} to={to}>{children}</Link>;
}

export default function Home() {
  const { sections } = usePluginData('docs-index');
  return (
    <Layout title="Context Gateway" description="Documentation for Context Gateway: permission-aware, cited and guardrailed context for AI agents.">
      <header className={styles.hero}>
        <p className={styles.eyebrow}>Context Gateway</p>
        <h1>Context that respects who is asking.</h1>
        <p className={styles.sub}>Cited, guardrailed answers from your own documents, over MCP, REST and A2A.</p>
        <div className={styles.actions}>
          <Link className="button button--primary button--lg" to="/docs/get-started/quickstart">Get started</Link>
          <More to="/docs/concepts">How it works</More>
        </div>
        <div className={styles.visual} role="img" aria-label="An agent asks a question. The gateway answers from the two spaces it may read, with sources, and leaves the finance space out.">
          <AsciiField className={styles.field} variant="wave" cols={190} rows={30} />
          <div className={styles.card}>
            <div className={styles.top}>
              <span className={styles.avatar}>DA</span>
              <span className={styles.who}>dev-assistant</span>
              <ul className={styles.spaces}>
                <li data-ok>engineering</li>
                <li data-ok>company</li>
                <li data-off><PiLock size={12} /> finance</li>
              </ul>
            </div>
            <p className={styles.question}>How do we roll back a deployment?</p>
            <p className={styles.reply}>Run the rollback job for the release, then confirm health on the status page.<sup>1</sup> Page the on-call lead if the job fails twice.<sup>2</sup></p>
            <ol className={styles.sources}>
              <li><b>1</b>engineering/service-deployment</li>
              <li><b>2</b>company/on-call-policy</li>
            </ol>
            <p className={styles.checked}><PiShieldCheck size={15} /> Guardrails passed. Finance was never searched.</p>
          </div>
        </div>
      </header>

      <section className={styles.gray}>
        <h2 className={styles.heading}>Everything an agent needs. Nothing it should not have.</h2>
        <ul className={styles.tiles}>
          {FEATURES.map(([Icon, title, text, to]) => (
            <li key={title} className={styles.tile}>
              <Icon size={34} className={styles.icon} aria-hidden="true" />
              <h3>{title}</h3>
              <p>{text}</p>
              <More to={to}>Learn more</More>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.white}>
        <h2 className={styles.heading}>From zero to a cited answer.</h2>
        <ol className={styles.steps}>
          {STEPS.map(([title, body, to], i) => (
            <li key={title}>
              <span>{i + 1}</span>
              <h3>{title}</h3>
              <p>{body}</p>
              <More to={to}>Open the guide</More>
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.gray}>
        <h2 className={styles.heading}>Explore the documentation.</h2>
        <ul className={`${styles.tiles} ${styles.three}`}>
          {sections.map((s) => (
            <li key={s.key} className={styles.tile}>
              <PluginIcon name={ICONS[s.key]} size={40} />
              <h3>{s.title}</h3>
              <p>{s.text}</p>
              <More to={s.to}>Browse {s.title.toLowerCase()}</More>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.white}>
        <h2 className={styles.heading}>{plugins.length} things it plugs into.</h2>
        <p className={styles.lead}>Stores, connectors, parsers, guardrails and models, built in or one module away.</p>
        <ul className={styles.chips}>
          {FEATURED.map((slug) => plugins.find((p) => p.slug === slug)).filter(Boolean).map((p) => (
            <li key={p.slug}><Link to={`/marketplace/${p.slug}`}><PluginIcon name={p.name} kind={p.kind} size={24} />{p.title}</Link></li>
          ))}
        </ul>
        <More to="/marketplace">Browse the marketplace</More>
      </section>

      <section className={`${styles.gray} ${styles.closing}`}>
        <h2 className={styles.heading}>Run it in five minutes.</h2>
        <div className={styles.actions}>
          <Link className="button button--primary button--lg" to="/docs/get-started/quickstart">Open the quickstart</Link>
          <More to="/docs/reference">Read the reference</More>
        </div>
      </section>
    </Layout>
  );
}
