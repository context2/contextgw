import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import CodeBlock from '@theme/CodeBlock';
import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';
import Architecture from '@site/src/components/Architecture';
import RequestFlow from '@site/src/components/RequestFlow';
import styles from './index.module.css';

const repo = 'https://github.com/context2/cx';
const install = 'docker compose -f deploy/compose.yaml up --build';

const principles = [
  {
    title: 'Isolation before ranking',
    text: 'Access is enforced inside every store query. Documents a caller cannot read never shape results or scores.',
    to: '/docs/core-concepts/identity-and-access',
  },
  {
    title: 'Delegation as intersection',
    text: 'An agent acting for a user sees only what both of them may read, down to per-document ACLs.',
    to: '/docs/core-concepts/identity-and-access',
  },
  {
    title: 'Hybrid retrieval',
    text: 'Keyword and vector search with small int8 models, reranking, freshness and a knowledge graph.',
    to: '/docs/core-concepts/retrieval',
  },
  {
    title: 'Guardrails on the way out',
    text: 'Secrets and PII are redacted and prompt injection is flagged, with chains per space and an OPA policy.',
    to: '/docs/core-concepts/guardrails',
  },
  {
    title: 'Memory, versions and audit',
    text: 'Memory per agent and user, rollback to any space version, and an audit line for every read.',
    to: '/docs/key-features/features',
  },
  {
    title: 'Configured, not forked',
    text: 'Stores, connectors, parsers, models and policies are chosen in cx.yaml, or brought as your own classes.',
    to: '/docs/developers/plugins',
  },
];

const bindings = [
  {
    value: 'mcp', label: 'MCP', to: '/docs/userguide/mcp', language: 'json',
    text: 'Tools, document resources and a cited-answer prompt over Streamable HTTP.',
    code: `{
  "mcpServers": {
    "context-gateway": {
      "type": "http",
      "url": "http://localhost:8080/mcp",
      "headers": { "Authorization": "Bearer <your token>" }
    }
  }
}`,
  },
  {
    value: 'rest', label: 'REST', to: '/docs/userguide/rest', language: 'bash',
    text: 'A versioned API with an OpenAPI 3.1 description and RFC 9457 errors.',
    code: `curl -s localhost:8080/cx/v1/search -H "Authorization: Bearer $TOKEN" \\
  -H 'content-type: application/json' \\
  -d '{"query": "how do I roll back a deployment?", "token_budget": 800}'`,
  },
  {
    value: 'a2a', label: 'A2A', to: '/docs/userguide/a2a', language: 'bash',
    text: 'An agent card and JSON-RPC message/send for agents that delegate questions.',
    code: `curl -s localhost:8080/a2a -H "Authorization: Bearer $TOKEN" \\
  -H 'content-type: application/json' -d '{
  "jsonrpc": "2.0", "id": 1, "method": "message/send",
  "params": {"message": {"role": "user", "messageId": "1",
    "parts": [{"kind": "text", "text": "How do we roll back?"}]}}
}'`,
  },
  {
    value: 'gateway', label: 'AI gateways', to: '/docs/userguide/ai-gateways', language: 'bash',
    text: 'Point an LLM route at cx: context is added to the request, then it is forwarded upstream.',
    code: `curl -s localhost:8080/v1/chat/completions -H "Authorization: Bearer $TOKEN" \\
  -H 'content-type: application/json' -d '{
  "model": "gpt-4o-mini",
  "messages": [{"role": "user", "content": "How do I roll back a deployment?"}]
}'`,
  },
];

const runs = [
  {
    value: 'source', label: 'From source', to: '/docs/installation/from-source',
    text: 'Python 3.11 or newer. REST, MCP and the console on port 8080.',
    code: `python3 -m venv .venv
.venv/bin/pip install -e ".[onnx,documents,tiktoken]"
.venv/bin/cx serve
.venv/bin/cx token console-admin --group admins   # sign in at /console`,
  },
  {
    value: 'compose', label: 'Docker Compose', to: '/docs/installation/docker-compose',
    text: 'The gateway with Valkey, OPA, OpenTelemetry and Jaeger.',
    code: install,
  },
  {
    value: 'k8s', label: 'Kubernetes', to: '/docs/installation/kubernetes',
    text: 'A Kustomize spec in the cx-system namespace.',
    code: `docker build -t cx:local .
# load or push the image, then:
kubectl apply -k deploy/k8s`,
  },
];

function Logo({ size = 56 }) {
  return (
    <svg className={styles.mark} viewBox="4 4 24 24" width={size} height={size} aria-hidden="true">
      <path d="M19.147 8.212A8.4 8.4 0 1 0 19.147 23.788" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M23.123 11.549A8.4 8.4 0 0 1 23.123 20.451" fill="none" stroke="#65a30d" strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  );
}

function Copy({ text }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className={styles.install}>
      <span aria-hidden="true">$</span>
      <code>{text}</code>
      <button type="button" onClick={copy} aria-label="Copy the command">{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

function Snippets({ items, groupId }) {
  return (
    <Tabs groupId={groupId} className={styles.tabs}>
      {items.map((item) => (
        <TabItem key={item.value} value={item.value} label={item.label}>
          <div className={styles.snippet}>
            <p>
              {item.text} <Link to={item.to}>{item.label} guide</Link>
            </p>
            <CodeBlock language={item.language || 'bash'}>{item.code}</CodeBlock>
          </div>
        </TabItem>
      ))}
    </Tabs>
  );
}

export default function Home() {
  return (
    <Layout
      title="Context Gateway"
      description="CXT2 Context Gateway: permission-aware, cited and guardrailed context for AI agents over MCP, REST and A2A.">
      <header className={styles.hero}>
        <div className="container">
          <div className={styles.lockup}>
            <Logo />
            <span className={styles.wordmark}>CXT2</span>
            <span className={styles.product}>Context Gateway</span>
          </div>
          <h1 className={styles.title}>Context your agents are allowed to see.</h1>
          <p className={styles.tagline}>
            One gateway between your agents and your knowledge. Every result is filtered to what the caller may read,
            cited, guardrailed and sized to a token budget, over MCP, REST and A2A.
          </p>
          <div className={styles.actions}>
            <Link className={`button button--lg ${styles.primary}`} to="/docs/get-started/quickstart">Get started</Link>
            <Link className="button button--lg button--outline button--secondary" to="/docs/">Documentation</Link>
            <Link className={`button button--lg button--link ${styles.github}`} href={repo}>GitHub</Link>
          </div>
          <Copy text={install} />
        </div>
      </header>

      <main>
        <section className={styles.section} aria-labelledby="where">
          <div className="container">
            <div className={styles.intro}>
              <h2 id="where">Where it sits</h2>
              <p>
                Between your agents and your knowledge, as its own layer. Agents call it directly or through the AI
                gateway you already run, and it reads from the sources you already have.
              </p>
            </div>
            <Architecture />
          </div>
        </section>

        <section className={`${styles.section} ${styles.subtle}`} aria-labelledby="flow">
          <div className="container">
            <div className={styles.intro}>
              <h2 id="flow">Follow one request</h2>
              <p>
                Pick who is asking and watch the same search pass through the gateway. Change the caller and the
                answer changes, because access is decided before anything is ranked.
              </p>
            </div>
            <RequestFlow />
          </div>
        </section>

        <section className={styles.section} aria-labelledby="principles">
          <div className="container">
            <div className={styles.intro}>
              <h2 id="principles">How it is built</h2>
              <p>
                cx implements the <Link to="/docs/reference/specification">Context Interface Specification</Link>, a
                vendor-neutral contract for serving context to agents.
              </p>
            </div>
            <ol className={styles.principles}>
              {principles.map((p, i) => (
                <li key={p.title}>
                  <span className={styles.index}>{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <h3><Link to={p.to}>{p.title}</Link></h3>
                    <p>{p.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={`${styles.section} ${styles.subtle}`} aria-labelledby="connect">
          <div className={`container ${styles.split}`}>
            <div className={styles.side}>
              <h2 id="connect">Connect from anything</h2>
              <p>The same operations and the same access checks behind every binding, behind any AI gateway or none.</p>
            </div>
            <Snippets items={bindings} groupId="binding" />
          </div>
        </section>

        <section className={styles.section} aria-labelledby="run">
          <div className={`container ${styles.split}`}>
            <div className={styles.side}>
              <h2 id="run">Run it</h2>
              <p>From a checkout of the repository. Apache-2.0, no account, no hosted service.</p>
            </div>
            <Snippets items={runs} groupId="install" />
          </div>
        </section>

        <section className={styles.closing}>
          <div className="container">
            <Link className={styles.next} to="/docs/get-started/first-space">
              <strong>Create your first space</strong>
              <span>Point cx at a folder and grant it to a group.</span>
            </Link>
            <Link className={styles.next} to="/docs/get-started/connect-an-agent">
              <strong>Connect an agent</strong>
              <span>Issue a token and add the MCP server.</span>
            </Link>
            <Link className={styles.next} to="/docs/research/paper">
              <strong>Read the paper</strong>
              <span>The design, its trade-offs and the evaluation.</span>
            </Link>
          </div>
        </section>
      </main>
    </Layout>
  );
}
