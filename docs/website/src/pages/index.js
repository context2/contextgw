import React from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import useBaseUrl from '@docusaurus/useBaseUrl';
import { useHistory } from '@docusaurus/router';
import { Architecture } from '@site/src/components/Diagrams';
import { GuardrailFan } from '@site/src/components/Fan';
import { MobileArchitecture } from '@site/src/components/Mobile';
import Logos from '@site/src/components/Logos';
import PluginIcon from '@site/src/components/PluginIcon';
import Terminal from '@site/src/components/Terminal';
import { plugins } from '@site/src/data/plugins';
import styles from './index.module.css';

const TRY = [
  ['Run it with Docker', '/docs/installation/docker-compose'], ['Connect Claude over MCP', '/docs/userguide/mcp'],
  ['Index a GitHub repository', '/docs/userguide/connectors'], ['Redact secrets', '/docs/core-concepts/guardrails'],
  ['Act for a user', '/docs/tutorials/delegated-access'],
];

const TERMINALS = [
  { name: '~/start', note: 'The gateway and its services on one host.', to: '/docs/installation/docker-compose',
    lines: ['git clone https://github.com/context2/contextgw.git', 'cd contextgw', 'docker compose -f deploy/compose.yaml up --build'] },
  { name: '~/mcp', note: 'Give Claude Code the gateway as an MCP server.', to: '/docs/userguide/mcp',
    lines: ['claude mcp add --transport http context-gateway http://localhost:8080/mcp --header "Authorization: Bearer $TOKEN"'] },
  { name: '~/search', note: 'Cited passages, filtered to what the token may read.', to: '/docs/userguide/rest',
    lines: ["curl -s localhost:8080/cx/v1/search -H \"Authorization: Bearer $TOKEN\" -H 'content-type: application/json' -d '{\"query\": \"how do I roll back?\"}'"] },
  { name: '~/tokens', note: 'A token names an agent and its groups.', to: '/docs/administrator/tokens',
    lines: ['cx token support-bot --group support'] },
  { name: '~/modules', note: 'Add a connector or model when you need it.', to: '/docs/installation/optional-modules',
    lines: ['cx module install github'] },
  { name: '~/quality', note: 'Score retrieval on your own questions, and gate CI.', to: '/docs/reference/cli',
    lines: ['cx eval --min-recall 0.9 --min-mrr 0.8'] },
];

const AREAS = [
  ['files', 'Knowledge', 'Spaces, connectors, documents, tables and versions.', '/docs/userguide/spaces', '/docs/userguide/connectors', '/docs/reference/configuration'],
  ['cross-encoder', 'Retrieval', 'Hybrid search, augmentation and memory.', '/docs/core-concepts/retrieval', '/docs/userguide/search', '/docs/reference/rest-api'],
  ['grants', 'Access', 'Identity, grants, delegation and policy.', '/docs/core-concepts/identity-and-access', '/docs/tutorials/delegated-access', '/docs/administrator/policy'],
  ['safety-classifier', 'Guardrails', 'Redaction, injection flags and per-space chains.', '/docs/core-concepts/guardrails', '/docs/tutorials/guard-llm-traffic', '/docs/administrator/guardrails'],
  ['eval-and-train', 'Observability', 'Audit log, traces, limits and quality.', '/docs/administrator/observability', '/docs/administrator/limits', '/docs/reference/flags-and-errors'],
  ['links', 'Extend', 'Plugins, modules and the CXI standard.', '/docs/developers/plugins', '/docs/developers/modules', '/docs/reference/specification'],
];

const FEATURED = ['store-postgres', 'connector-github', 'connector-confluence', 'connector-slack', 'guardrail-secrets-redaction', 'policy-opa', 'store-qdrant', 'telemetry-otel'];

function Heading({ number, tag, lead, strong, children }) {
  return (
    <header className={styles.heading}>
      <p className={styles.eyebrow}>{number} · <mark>{tag}</mark></p>
      <h2>{lead} <em>{strong}</em></h2>
      <p>{children}</p>
    </header>
  );
}

export default function Home() {
  const history = useHistory();
  const search = useBaseUrl('/search');
  const submit = (e) => {
    e.preventDefault();
    const q = new FormData(e.currentTarget).get('q').trim();
    if (q) history.push(`${search}?q=${encodeURIComponent(q)}`);
  };
  return (
    <Layout title="CXT2 Context Gateway" description="CXT2 Context Gateway serves permission-aware, cited and guardrailed context to AI agents over MCP, REST and A2A.">
      <header className={styles.hero}>
        <div className="container">
          <p className={styles.eyebrow}>Context Gateway · <mark>Documentation</mark></p>
          <h1>What should your agents <em>know?</em></h1>
          <p className={styles.lead}>Self-hosted, open source context for AI agents: cited, guardrailed, and only what the caller may read.</p>
          <form className={styles.search} role="search" onSubmit={submit}>
            <input name="q" type="search" placeholder="Search the documentation…" aria-label="Search the documentation" />
            <button type="submit">Search</button>
          </form>
          <div className={styles.try}>
            <span>Try</span>
            {TRY.map(([label, to]) => <Link key={to} to={to}>{label}</Link>)}
          </div>
          <Link className={styles.all} to="/docs/">View all documentation →</Link>
        </div>
      </header>
      <Logos />

      <main className="container">
        <section className={styles.section}>
          <Heading number="01" tag="Quickstart" lead="Build from your" strong="terminal">Run the gateway, connect an agent and ask it something.</Heading>
          <div className={styles.terminals}>{TERMINALS.map((t) => <Terminal key={t.name} {...t} />)}</div>
        </section>

        <section className={styles.section}>
          <Heading number="02" tag="Platform" lead="Everything between agents and" strong="knowledge">Pick an area to learn it, follow a guide, or look something up.</Heading>
          <div className={styles.areas}>
            {AREAS.map(([icon, title, text, overview, guide, reference]) => (
              <article key={title}>
                <PluginIcon name={icon} size={40} />
                <h3>{title}</h3>
                <p>{text}</p>
                <ul>
                  {[['Overview', overview], ['How-to guide', guide], ['Reference', reference]].map(([label, to]) => (
                    <li key={label}><Link to={to}>{label}<span aria-hidden="true">→</span></Link></li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.section}>
          <Heading number="03" tag="How it works" lead="One request," strong="four layers">Every request passes them in order. A check that cannot run denies the request.</Heading>
          <GuardrailFan />
          <div className={styles.desktop}><Architecture /></div>
          <div className={styles.mobile}><MobileArchitecture /></div>
        </section>

        <section className={styles.section}>
          <Heading number="04" tag="Plugins" lead="Plug in what you" strong="run">{plugins.length} stores, connectors, parsers, guardrails and models.</Heading>
          <div className={styles.featured}>
            {FEATURED.map((slug) => plugins.find((p) => p.slug === slug)).filter(Boolean).map((p) => (
              <Link key={p.slug} className="cx-card" to={`/plugins/${p.slug}`}><PluginIcon name={p.name} kind={p.kind} size={40} />{p.title}</Link>
            ))}
          </div>
          <Link className={styles.all} to="/plugins">Browse the Plugin Hub →</Link>
        </section>
      </main>
    </Layout>
  );
}
