import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import styles from './styles.module.css';

// Where Context Gateway sits: callers, an optional AI gateway, the gateway's own layers, and your knowledge.
// Every node is selectable and explains its part, with a link to the guide.

const NODES = {
  callers: {
    title: 'Agents and apps',
    items: ['MCP clients', 'Services', 'Other agents', 'LLM apps'],
    detail: 'Anything that needs knowledge: coding agents and chat clients over MCP, services over REST, agents that delegate over A2A, and apps whose LLM traffic passes through. Each one presents a bearer token from your identity provider.',
    to: '/docs/get-started/connect-an-agent',
  },
  gateway: {
    title: 'AI gateway',
    tag: 'Optional',
    items: ['agentgateway', 'Kong', 'WSO2 AI Gateway'],
    detail: 'If you already route agent and LLM traffic through an AI gateway, put cx behind it: the gateway forwards MCP and context calls, and its LLM route can point at cx so context is added before the request goes upstream. Without one, agents call cx directly.',
    to: '/docs/userguide/ai-gateways',
  },
  bindings: {
    title: 'Bindings',
    layer: 'REST, MCP, A2A, chat passthrough',
    detail: 'One process serves every binding. Each operation is implemented once in the core; the bindings only authenticate the caller and pass the request through, so every way in gets the same checks.',
    to: '/docs/core-concepts/architecture',
  },
  identity: {
    title: 'Identity',
    layer: 'JWT, JWKS, delegation',
    detail: 'Signature, issuer, audience and expiry are checked against your identity provider\'s keys. A token can name an agent acting for a user, and then both identities are carried into every check.',
    to: '/docs/core-concepts/identity-and-access',
  },
  policy: {
    title: 'Policy',
    layer: 'Space grants, document ACLs, OPA',
    detail: 'Space grants decide which spaces a caller may read, document ACLs narrow them, and an optional OPA policy can narrow them further. The result scopes the store query itself.',
    to: '/docs/core-concepts/identity-and-access',
  },
  retrieval: {
    title: 'Retrieval',
    layer: 'Hybrid search, rerank, graph',
    detail: 'Keyword and vector search fused with reciprocal rank fusion, then freshness, reranking, de-duplication and a knowledge graph of entities and links. Only chunks the caller may read are candidates.',
    to: '/docs/core-concepts/retrieval',
  },
  guardrails: {
    title: 'Guardrails',
    layer: 'Redaction, injection flags',
    detail: 'A chain per space runs on everything that leaves. Secrets are redacted, and PII too when you turn it on. Prompt injection is flagged, and invisible text and exfiltration links are removed.',
    to: '/docs/core-concepts/guardrails',
  },
  audit: {
    title: 'Audit and budget',
    layer: 'Budgets, audit log, traces',
    detail: 'Results are fitted to the caller\'s token budget, and every request writes one audit line: who asked, which spaces and documents came back, and any flags. Never the query or the content.',
    to: '/docs/key-features/features',
  },
  knowledge: {
    title: 'Your knowledge',
    items: ['Folders', 'GitHub', 'Confluence', 'JSON APIs', 'Pushed documents'],
    detail: 'Connectors sync each space on a schedule or on a webhook, parsers read Markdown, HTML, PDF and Word, and chunks are indexed into SQLite, Postgres or Qdrant with their ACLs. Every space keeps versions you can roll back to.',
    to: '/docs/userguide/connectors',
  },
};

const LAYERS = ['bindings', 'identity', 'policy', 'retrieval', 'guardrails', 'audit'];

function Wire({ label, off }) {
  return (
    <div className={off ? `${styles.wire} ${styles.off}` : styles.wire} aria-hidden="true">
      <span className={styles.wireLabel}>{label}</span>
      <span className={styles.line}><i /><i /></span>
    </div>
  );
}

function Lane({ id, selected, onSelect, muted }) {
  const node = NODES[id];
  return (
    <button
      type="button"
      className={[styles.lane, selected && styles.selected, muted && styles.muted].filter(Boolean).join(' ')}
      aria-pressed={selected}
      onClick={() => onSelect(id)}>
      <span className={styles.laneHead}>
        <strong>{node.title}</strong>
        {node.tag && <em>{node.tag}</em>}
      </span>
      <span className={styles.items}>
        {node.items.map((item) => <span key={item}>{item}</span>)}
      </span>
    </button>
  );
}

export default function Architecture() {
  const [direct, setDirect] = useState(true);
  const [selected, setSelected] = useState('policy');
  const node = NODES[selected];

  return (
    <div className={styles.arch}>
      <div className={styles.toolbar}>
        <div className={styles.toggle} role="radiogroup" aria-label="Route">
          <button type="button" role="radio" aria-checked={direct} className={direct ? styles.on : undefined}
            onClick={() => setDirect(true)}>Agents call cx directly</button>
          <button type="button" role="radio" aria-checked={!direct} className={!direct ? styles.on : undefined}
            onClick={() => { setDirect(false); setSelected('gateway'); }}>Behind an AI gateway</button>
        </div>
        <span className={styles.hint}>Select any part to see what it does</span>
      </div>

      <div className={direct ? `${styles.diagram} ${styles.direct}` : styles.diagram}>
        <Lane id="callers" selected={selected === 'callers'} onSelect={setSelected} />
        <Wire label={direct ? 'MCP, REST, A2A' : 'MCP and LLM traffic'} />
        <Lane id="gateway" selected={selected === 'gateway'} onSelect={setSelected} muted={direct} />
        <Wire label="context calls" off={direct} />

        <div className={styles.core}>
          <div className={styles.coreHead}>
            <strong>Context Gateway</strong>
            <span>one process, every binding</span>
          </div>
          <ol className={styles.layers}>
            {LAYERS.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={selected === id}
                  className={selected === id ? `${styles.layer} ${styles.selected}` : styles.layer}
                  onClick={() => setSelected(id)}>
                  <strong>{NODES[id].title}</strong>
                  <span>{NODES[id].layer}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>

        <Wire label="scoped queries" />
        <Lane id="knowledge" selected={selected === 'knowledge'} onSelect={setSelected} />
      </div>

      <div className={styles.detail} aria-live="polite">
        <div>
          <h3>{node.title}</h3>
          <p>{node.detail}</p>
        </div>
        <Link className={styles.more} to={node.to}>Read more</Link>
      </div>
    </div>
  );
}
