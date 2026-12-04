import React from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import CodeBlock from '@theme/CodeBlock';
import useBaseUrl from '@docusaurus/useBaseUrl';
import styles from './index.module.css';

const repo = 'https://github.com/context2/cx';

const flow = [
  { title: 'Agents and apps', text: 'MCP clients, services, other agents and LLM traffic.' },
  { title: 'Any AI gateway', text: 'Optional. Agents can also connect directly.' },
  { title: 'Context Gateway', text: 'Validates the token, filters by access, ranks, applies guardrails and audits.', core: true },
  { title: 'Your knowledge', text: 'Folders, GitHub, Confluence, JSON APIs and pushed documents.' },
];

const features = [
  {
    title: 'Isolation before ranking',
    text: 'Access is enforced inside every store query, so hidden documents never shape results or scores.',
    to: '/docs/core-concepts/identity-and-access',
  },
  {
    title: 'Delegation as intersection',
    text: 'An agent acting for a user sees only what both the agent and the user may read.',
    to: '/docs/core-concepts/identity-and-access',
  },
  {
    title: 'Hybrid retrieval',
    text: 'Keyword and vector search with small int8 models, reranking, freshness and a knowledge graph.',
    to: '/docs/core-concepts/retrieval',
  },
  {
    title: 'Guardrails',
    text: 'Secrets and PII redaction, prompt-injection flags, chains per space and a bundled OPA policy.',
    to: '/docs/core-concepts/guardrails',
  },
  {
    title: 'Memory, versions and audit',
    text: 'Memory per agent and user, rollback to an earlier space version, and an audit record for reads.',
    to: '/docs/key-features/features',
  },
  {
    title: 'Pluggable by configuration',
    text: 'Choose stores, connectors, parsers, models and policies in cx.yaml, or bring your own classes.',
    to: '/docs/developers/plugins',
  },
];

const bindings = [
  { title: 'MCP', text: 'Tools, document resources and a cited-answer prompt over Streamable HTTP.', to: '/docs/userguide/mcp' },
  { title: 'REST', text: 'A versioned API with an OpenAPI 3.1 description and RFC 9457 errors.', to: '/docs/userguide/rest' },
  { title: 'A2A', text: 'An agent card and JSON-RPC message/send for agents that delegate questions.', to: '/docs/userguide/a2a' },
  { title: 'AI gateways', text: 'Context injection and a chat-completions passthrough for LLM routes.', to: '/docs/userguide/ai-gateways' },
];

const starts = [
  {
    title: 'From source',
    text: 'Needs Python 3.11 or newer.',
    code: 'python3 -m venv .venv\n.venv/bin/pip install -e ".[onnx,documents,tiktoken]"\n.venv/bin/cx serve',
    to: '/docs/installation/from-source',
  },
  {
    title: 'Docker Compose',
    text: 'The gateway with Valkey, OPA, OpenTelemetry and Jaeger.',
    code: 'docker compose -f deploy/compose.yaml up --build',
    to: '/docs/installation/docker-compose',
  },
  {
    title: 'Kubernetes',
    text: 'A Kustomize spec in the cx-system namespace.',
    code: 'docker build -t cx:local .\n# load or push the image, then:\nkubectl apply -k deploy/k8s',
    to: '/docs/installation/kubernetes',
  },
];

function Section({ id, title, lead, subtle, children }) {
  return (
    <section className={subtle ? `${styles.section} ${styles.subtle}` : styles.section} aria-labelledby={id}>
      <div className="container">
        <h2 id={id} className={styles.heading}>{title}</h2>
        {lead && <p className={styles.lead}>{lead}</p>}
        {children}
      </div>
    </section>
  );
}

function Cards({ items, narrow }) {
  return (
    <ul className={narrow ? `${styles.grid} ${styles.four}` : styles.grid}>
      {items.map((item) => (
        <li key={item.title}>
          <Link className={styles.card} to={item.to}>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function Home() {
  return (
    <Layout
      title="Context Gateway"
      description="Context Gateway by CXT2: permission-aware, cited and guardrailed context for AI agents.">
      <header className={styles.hero}>
        <div className="container">
          <div className={styles.brand}>
            <img className={styles.logo} src={useBaseUrl('img/logo.svg')} width="128" height="128" alt="" />
            <div>
              <h1 className={styles.title}>Context Gateway</h1>
              <p className={styles.tagline}>
                Permission-aware context for AI agents. Every result is cited, filtered to what the caller may read,
                guardrailed and sized to a token budget.
              </p>
            </div>
          </div>
          <div className={styles.actions}>
            <Link className={`button button--lg ${styles.primary}`} to="/docs/get-started/quickstart">Get started</Link>
            <Link className="button button--lg button--outline button--secondary" to="/docs/">Read the docs</Link>
            <Link className="button button--lg button--link" href={repo}>View on GitHub</Link>
          </div>
          <p className={styles.meta}>Open source under Apache-2.0</p>
        </div>
      </header>

      <main>
        <Section
          id="what"
          title="What is Context Gateway?"
          lead="Context Gateway (cx) answers agents' knowledge requests over MCP, REST and A2A, behind any AI gateway or none. It implements the Context Interface Specification (CXI), a vendor-neutral contract for serving context.">
          <ol className={styles.flow} aria-label="How a request flows">
            {flow.map((step) => (
              <li key={step.title} className={step.core ? styles.core : undefined}>
                <strong>{step.title}</strong>
                <span>{step.text}</span>
              </li>
            ))}
          </ol>
          <p className={styles.more}>
            <Link to="/docs/core-concepts/architecture">See the architecture</Link>
            <Link to="/docs/reference/specification">Read the CXI specification</Link>
          </p>
        </Section>

        <Section id="features" title="Key features" subtle>
          <Cards items={features} />
        </Section>

        <Section id="bindings" title="Every way in" lead="The same operations and the same access checks behind each binding.">
          <Cards items={bindings} narrow />
        </Section>

        <Section id="start" title="Ways to start" lead="Run these from a checkout of the repository." subtle>
          <ul className={styles.grid}>
            {starts.map((start) => (
              <li key={start.title} className={styles.start}>
                <h3>{start.title}</h3>
                <p>{start.text}</p>
                <CodeBlock language="bash">{start.code}</CodeBlock>
                <Link to={start.to}>{start.title} guide</Link>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="next" title="Next steps">
          <div className={`${styles.actions} ${styles.next}`}>
            <Link className={`button button--lg ${styles.primary}`} to="/docs/get-started/first-space">Create your first space</Link>
            <Link className="button button--lg button--outline button--secondary" to="/docs/get-started/connect-an-agent">Connect an agent</Link>
            <Link className="button button--lg button--link" to="/docs/developers/contributing">Contribute</Link>
          </div>
        </Section>
      </main>
    </Layout>
  );
}
