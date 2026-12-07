import React from 'react';
import styles from './styles.module.css';

function Box({ x, y, w, h = 52, title, sub, tone }) {
  return (
    <g>
      <rect className={`${styles.box} ${tone ? styles[tone] : ''}`} x={x} y={y} width={w} height={h} rx="6" />
      <text className={styles.title} x={x + 14} y={y + h / 2 - 4}>{title}</text>
      <text className={styles.sub} x={x + 14} y={y + h / 2 + 14}>{sub}</text>
    </g>
  );
}

function Arrow({ d, id, tone, label, x, y }) {
  return (
    <g>
      <path className={`${styles.line} ${tone ? styles[tone] : ''}`} d={d} markerEnd={`url(#${id})`} />
      {label && <text className={styles.label} x={x} y={y}>{label}</text>}
    </g>
  );
}

function Head({ id, tone }) {
  return (
    <marker id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
      <path className={`${styles.head} ${tone ? styles[tone] : ''}`} d="M0 0L8 4L0 8z" />
    </marker>
  );
}

export function Access() {
  return (
    <svg className={styles.svg} viewBox="0 0 520 300" role="img"
      aria-label="An engineering token reaches the engineering and company spaces. A finance token reaches the company and finance spaces.">
      <defs>
        <Head id="eng" tone="eng" />
        <Head id="fin" tone="fin" />
      </defs>
      <rect className={styles.container} x="210" y="10" width="90" height="280" rx="8" />
      <text className={`${styles.title} ${styles.middle}`} x="255" y="146">Context</text>
      <text className={`${styles.title} ${styles.middle}`} x="255" y="164">Gateway</text>
      <Box x={2} y={50} w={150} title="Engineer" sub="group: engineering" tone="eng" />
      <Box x={2} y={198} w={150} title="Analyst" sub="group: finance" tone="fin" />
      <Box x={360} y={30} w={158} title="engineering" sub="space" />
      <Box x={360} y={124} w={158} title="company" sub="space, open to all" />
      <Box x={360} y={218} w={158} title="finance" sub="space" />
      <Arrow id="eng" tone="eng" d="M152 76 H210 C260 76 260 56 360 56" />
      <Arrow id="eng" tone="eng" d="M152 76 H210 C270 76 270 142 360 142" />
      <Arrow id="fin" tone="fin" d="M152 224 H210 C270 224 270 158 360 158" />
      <Arrow id="fin" tone="fin" d="M152 224 H210 C260 224 260 244 360 244" />
    </svg>
  );
}

const CALLERS = [
  ['MCP clients', 'coding and chat agents'],
  ['Services', 'your backends and SDKs'],
  ['Other agents', 'delegating questions'],
  ['LLM apps', 'chat completion traffic'],
];

const BINDINGS = [
  ['MCP', '/mcp'],
  ['REST', '/cx/v1'],
  ['A2A', '/a2a'],
  ['Chat passthrough', '/v1/chat/completions'],
];

const STEPS = [
  ['1. Identity', 'verify the bearer token'],
  ['2. Policy', 'space grants and ACLs'],
  ['3. Retrieval', 'hybrid search and rerank'],
  ['4. Guardrails', 'redact and flag'],
  ['5. Budget and audit', 'fit tokens, record request'],
];

const SERVICES = [
  ['Identity provider', 'JWKS keys'],
  ['OPA', 'can narrow access', 'optional'],
  ['Store', 'SQLite, Postgres, Qdrant'],
  ['LLM upstream', 'chat passthrough only', 'optional'],
  ['Audit log', 'no query or content'],
];

const quarter = (i) => 20 + i * 270;
const fifth = (i) => 20 + i * 218;

export function Architecture() {
  return (
    <div className={styles.scroll}>
      <svg className={`${styles.svg} ${styles.wide}`} viewBox="0 0 1100 576" role="img"
        aria-label="Callers reach Context Gateway through MCP, REST, A2A or chat passthrough, optionally behind an AI gateway. Each request passes identity, policy, retrieval, guardrails, and budget and audit. An ingestion pipeline indexes your sources into the store.">
        <defs><Head id="flow" /></defs>

        {CALLERS.map(([title, sub], i) => (
          <g key={title}>
            <Box x={quarter(i)} y={2} w={250} title={title} sub={sub} />
            <Arrow id="flow" d={`M${quarter(i) + 125} 54 V82`} />
          </g>
        ))}
        <rect className={`${styles.box} ${styles.optional}`} x="20" y="82" width="1060" height="36" rx="6" />
        <text className={`${styles.sub} ${styles.middle}`} x="550" y="104">
          AI gateway, optional: agentgateway, Kong or WSO2. Without one, callers connect directly.
        </text>
        <Arrow id="flow" d="M550 118 V150" />

        <rect className={styles.container} x="1" y="150" width="1098" height="230" rx="10" />
        <text className={styles.title} x="20" y="176">Context Gateway</text>
        {BINDINGS.map(([title, sub], i) => (
          <Box key={title} x={quarter(i)} y={190} w={250} title={title} sub={sub} />
        ))}
        <path className={styles.line} d="M145 242 V266 M415 242 V266 M685 242 V266 M955 242 V266 M955 266 H114" />
        <Arrow id="flow" d="M114 266 V302" label="every binding runs the same checks" x={126} y={290} />
        {STEPS.map(([title, sub], i) => (
          <g key={title}>
            <Box x={fifth(i)} y={302} w={188} h={60} title={title} sub={sub} />
            {i > 0 && <Arrow id="flow" d={`M${fifth(i) - 30} 332 H${fifth(i)}`} />}
          </g>
        ))}

        {SERVICES.map(([title, sub, tone], i) => (
          <g key={title}>
            <Arrow id="flow" d={`M${fifth(i) + 94} 362 V420`} />
            <Box x={fifth(i)} y={420} w={188} title={title} sub={sub} tone={tone} />
          </g>
        ))}

        <Box x={20} y={522} w={406} title="Your sources" sub="files, GitHub, Confluence, JSON APIs, pushed documents" />
        <Box x={456} y={522} w={188} title="Ingestion" sub="parse, chunk, embed" tone="own" />
        <Arrow id="flow" d="M426 548 H456" />
        <Arrow id="flow" d="M550 522 V472" label="index with ACLs" x={562} y={501} />
      </svg>
    </div>
  );
}
