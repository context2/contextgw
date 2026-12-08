// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// A picture for each plugin on a tile that follows the color scheme: the vendor's mark when it has one, otherwise gradient line art of what it does.
// Vendor marks belong to their owners.
import { type CSSProperties, type ReactNode, useId } from 'react';
import { FaSlack } from 'react-icons/fa6';
import {
  SiConfluence, SiGithub, SiGitlab, SiGoogledrive, SiHuggingface, SiJira, SiNatsdotio, SiNotion, SiOnnx,
  SiOpentelemetry, SiPostgresql, SiQdrant, SiSqlite, SiZendesk,
} from 'react-icons/si';
import { TbBrandAws, TbBrandOpenai } from 'react-icons/tb';
import opa from '../assets/opa.svg';

// [mark, brand colour]; no colour means the mark is black or white and follows the text
const BRANDS: Record<string, [typeof SiGithub, string?]> = {
  github: [SiGithub], 'github-issues': [SiGithub], gitlab: [SiGitlab, '#fc6d26'], confluence: [SiConfluence, '#2684ff'],
  jira: [SiJira, '#2684ff'], notion: [SiNotion], slack: [FaSlack, '#e01e5a'], 'google-drive': [SiGoogledrive, '#4285f4'],
  s3: [TbBrandAws, '#ff9900'], zendesk: [SiZendesk], sqlite: [SiSqlite, '#0f80cc'], postgres: [SiPostgresql, '#4169e1'],
  qdrant: [SiQdrant, '#dc244c'], nats: [SiNatsdotio, '#27aae1'], otel: [SiOpentelemetry, '#f5a800'],
  openai: [TbBrandOpenai], tiktoken: [TbBrandOpenai], onnx: [SiOnnx], 'sentence-transformers': [SiHuggingface, '#ff9d00'],
};

const A = 'url(#pi-line)';  // blue to teal line; each icon rewrites the id to its own
const B = 'var(--pi-gold)';  // gold highlight

const spark = (x: number, y: number, r = 4) => (
  <path d={`M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}z`} fill={B} stroke="none" />
);

const page = <path d="M12 6h17l9 9v27H12z M29 6v9h9" stroke={A} />;
const file = (label: string) => (
  <>{page}<rect x="6" y="24" width="30" height="13" rx="2" fill={B} stroke="none" />
    <text x="21" y="33.5" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--pi-bg)" stroke="none">{label}</text></>
);
const shield = <path d="M24 5l15 6v11c0 10-6 17-15 21C15 39 9 32 9 22V11z" stroke={A} />;

const DRAWINGS: Record<string, ReactNode> = {
  key: <><circle cx="17" cy="24" r="9" stroke={A} /><path d="M26 24h17 M36 24v8 M43 24v6" stroke={B} /></>,
  person: <><rect x="6" y="10" width="36" height="28" rx="3" stroke={A} /><circle cx="17" cy="21" r="4" stroke={B} />
    <path d="M11 32c1-7 11-7 12 0 M28 20h9 M28 27h9" stroke={B} /></>,
  guard: <>{shield}<path d="M17 24l5 5 10-11" stroke={B} /></>,
  alert: <>{shield}<path d="M24 16v11 M24 32.5v.5" stroke={B} /></>,
  hidden: <><path d="M5 24s7-12 19-12 19 12 19 12-7 12-19 12S5 24 5 24z" stroke={A} /><path d="M9 40L39 8" stroke={B} /></>,
  code: <><rect x="5" y="9" width="38" height="30" rx="3" stroke={A} /><path d="M18 19l-6 5 6 5 M30 19l6 5-6 5 M26 17l-4 14" stroke={B} /></>,
  link: <><path d="M20 28l8-8" stroke={B} /><path d="M22 15l4-4a8 8 0 0111 11l-4 4 M26 33l-4 4a8 8 0 01-11-11l4-4" stroke={A} /></>,
  ban: <><circle cx="24" cy="24" r="17" stroke={A} /><path d="M12 12l24 24" stroke={B} /></>,
  cloud: <><path d="M14 34a9 9 0 010-18 12 12 0 0123 3 7.5 7.5 0 01-1 15z" stroke={A} /><path d="M19 26h12 M27 22l4 4-4 4" stroke={B} /></>,
  chip: <><rect x="13" y="13" width="22" height="22" rx="3" stroke={A} /><path d="M18 7v6 M30 7v6 M18 35v6 M30 35v6 M7 18h6 M7 30h6 M35 18h6 M35 30h6" stroke={A} />
    <circle cx="24" cy="24" r="5" fill={B} stroke="none" /></>,
  sort: <><path d="M7 13h24 M7 24h18 M7 35h12" stroke={A} /><path d="M37 10v27 M31 31l6 6 6-6" stroke={B} /></>,
  chunks: <><rect x="8" y="6" width="32" height="10" rx="2" stroke={A} /><rect x="8" y="20" width="32" height="10" rx="2" stroke={B} />
    <rect x="8" y="34" width="32" height="8" rx="2" stroke={A} /></>,
  chat: <><path d="M6 9h28v20H17l-8 7v-7H6z" stroke={A} /><path d="M38 17h5v19h-3v6l-7-6H22" stroke={B} /></>,
  memory: <><ellipse cx="24" cy="12" rx="15" ry="6" stroke={B} /><path d="M9 12v24c0 8 30 8 30 0V12 M9 24c0 8 30 8 30 0" stroke={A} /></>,
  gauge: <><path d="M7 34a17 17 0 1134 0" stroke={A} /><path d="M24 34l9-11" stroke={B} /><circle cx="24" cy="34" r="3" fill={B} stroke="none" /></>,
  folder: <><path d="M5 11h13l4 5h21v23H5z" stroke={A} /><path d="M5 22h38" stroke={B} /></>,
  upload: <><path d="M8 30v10h32V30" stroke={A} /><path d="M24 33V8 M14 18L24 8l10 10" stroke={B} /></>,
  globe: <><circle cx="24" cy="24" r="17" stroke={A} /><path d="M7 24h34 M24 7c-11 10-11 24 0 34 M24 7c11 10 11 24 0 34" stroke={B} /></>,
  nodes: <><path d="M24 14v10 M24 24L12 34 M24 24l12 10" stroke={A} /><circle cx="24" cy="10" r="5" stroke={B} />
    <circle cx="11" cy="36" r="5" stroke={B} /><circle cx="37" cy="36" r="5" stroke={B} /></>,
};

const PLAIN = ['sort', 'chunks', 'upload', 'folder'];  // too busy for sparks

const BY_NAME: Record<string, string> = {
  'secrets-redaction': 'key', 'pii-redaction': 'person', 'presidio-pii': 'person', 'network-pii': 'person',
  'prompt-injection-scan': 'alert', 'injection-classifier': 'alert', 'safety-classifier': 'guard', 'invisible-text': 'hidden',
  'markup-sanitizer': 'code', 'exfiltration-links': 'link', links: 'link', denylist: 'ban', remote: 'cloud', 'docling-serve': 'cloud',
  grants: 'key', 'shared-rate-limits': 'gauge', files: 'folder', upload: 'upload', sitemap: 'globe', servicenow: 'cloud',
  sharepoint: 'folder', headings: 'chunks', whole: 'chunks', conversation: 'chat', 'cross-encoder': 'sort',
  'eval-and-train': 'gauge', 'links-graph': 'nodes', 'conformance-kit': 'guard',
};
const BY_KIND: Record<string, string> = {
  guardrail: 'guard', policy: 'guard', embedder: 'chip', reranker: 'sort', chunker: 'chunks', tokenizer: 'chunks',
  rewriter: 'chat', memory: 'memory', summarizer: 'chip', contextualizer: 'chip', extractor: 'nodes', connector: 'cloud', limits: 'gauge',
};
const FILES: Record<string, string> = { markdown: 'MD', text: 'TXT', html: 'HTML', csv: 'CSV', pdf: 'PDF', docx: 'DOC', docling: 'DOC', json: 'JSON', code: 'CODE' };

export function PluginIcon({ name, kind = 'guardrail', size = 48 }: { name: string; kind?: string; size?: number }) {
  const id = useId();
  const brand = BRANDS[name];
  let art: ReactNode;
  if (name === 'opa') art = <img src={opa} alt="" width={size * 0.66} height={size * 0.66} />;
  else if (brand) {
    const [Mark, color] = brand;
    art = <Mark size={size * 0.54} color={color ?? 'var(--pi-ink)'} />;
  } else {
    const key = BY_NAME[name] ?? BY_KIND[kind] ?? 'chip';
    art = (
      <svg width={size * 0.76} height={size * 0.76} viewBox="0 0 48 48" fill="none" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="6" y1="42" x2="42" y2="6">
          <stop offset="0" style={{ stopColor: 'var(--pi-from)' }} /><stop offset="0.5" style={{ stopColor: 'var(--pi-mid)' }} /><stop offset="1" style={{ stopColor: 'var(--pi-to)' }} />
        </linearGradient>
        <g className="pi-art" style={{ '--pi-line': `url(#${id})` } as CSSProperties}>
          {FILES[name] ? file(FILES[name]) : DRAWINGS[key]}
          {!FILES[name] && !PLAIN.includes(key) && <>{spark(41, 8, 5)}{spark(7, 40, 3)}</>}
        </g>
      </svg>
    );
  }
  return <span className="pi" aria-hidden="true" style={{ width: size, height: size, borderRadius: size * 0.18 }}>{art}</span>;
}
