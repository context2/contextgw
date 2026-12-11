// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// A plugin's tile: the vendor's mark (owned by the vendor) when it has one, otherwise characters drawn as what it does.
import type { ReactNode } from 'react';
import { FaSlack } from 'react-icons/fa6';
import {
  SiConfluence, SiGithub, SiGitlab, SiGoogledrive, SiHuggingface, SiJira, SiNatsdotio, SiNotion, SiOnnx,
  SiOpentelemetry, SiPostgresql, SiQdrant, SiZendesk,
} from 'react-icons/si';
import { TbBrandAws, TbBrandOpenai } from 'react-icons/tb';
import opa from '../assets/opa.svg';

// [mark, brand colour]; no colour means the mark is black or white and follows the text
const BRANDS: Record<string, [typeof SiGithub, string?]> = {
  github: [SiGithub], 'github-issues': [SiGithub], gitlab: [SiGitlab, '#fc6d26'], confluence: [SiConfluence, '#2684ff'],
  jira: [SiJira, '#2684ff'], notion: [SiNotion], slack: [FaSlack, '#e01e5a'], 'google-drive': [SiGoogledrive, '#4285f4'],
  s3: [TbBrandAws, '#ff9900'], zendesk: [SiZendesk], postgres: [SiPostgresql, '#4169e1'],
  qdrant: [SiQdrant, '#dc244c'], nats: [SiNatsdotio, '#27aae1'], otel: [SiOpentelemetry, '#f5a800'],
  openai: [TbBrandOpenai], tiktoken: [TbBrandOpenai], onnx: [SiOnnx], 'sentence-transformers': [SiHuggingface, '#ff9d00'],
};

// Line art drawn in characters, one string per row; the gradient and its sweep come from the stylesheet
const ART: Record<string, string[]> = {
  key: ["  .--.      ", " (    )-----", "  `--'  |||"],
  person: [".---------.", "| o   === |", "|/|\\  === |", "|/ \\      |", "`---------'"],
  guard: [" .-------. ", " | \\   / | ", " |  \\ /  | ", "  \\  v  /  ", "   `---'   "],
  alert: [" .-------. ", " |   !   | ", " |   !   | ", "  \\  .  /  ", "   `---'   "],
  hidden: ["  .-----.  ", " ( ( o ) ) ", "  `-----'  ", "  //////   "],
  code: [".---------.", "|  < / >  |", "|   </>   |", "`---------'"],
  link: ["  .--. .--.", " (  )-(  ) ", "  `--' `--'"],
  ban: ["  .-----.  ", " /  \\\\    \\ ", "|    \\\\   |", " \\    \\\\ /  ", "  `-----'  "],
  cloud: ["   .--.    ", " .(    ).  ", "(  ----->  )", " `--------' "],
  chip: [" | | | | | ", ".---------.", "|  [###]  |", "`---------'", " | | | | | "],
  sort: ["#######    ", "#####      ", "###        ", "      \\|/  "],
  chunks: [".---------.", "|#########|", "|---------|", "|#########|", "`---------'"],
  chat: [".-------.  ", "| ..... |  ", "`--. .--'--.", "   |  | .. |", "   `--'----'"],
  memory: ["  .-----.  ", " (_______) ", " |  ###  | ", " (_______) ", "  `-----'  "],
  gauge: ["  .-----.  ", " /  \\    \\ ", "|    \\ o  |", "`---------'"],
  folder: [".--.       ", "|  `------.", "|  ______ |", "|         |", "`---------'"],
  upload: ["    /\\     ", "   /||\\    ", "    ||     ", ".---'`---. ", "`---------'"],
  globe: ["  .-----.  ", " / ~ | ~ \\ ", "|--- + ---|", " \\ ~ | ~ / ", "  `-----'  "],
  nodes: ["    (o)    ", "    /|\\    ", "   / | \\   ", " (o)  .  (o)"],
};
const ascii = (key: string, label?: string): string => {
  if (label) {
    const pad = Math.max(0, Math.floor((9 - label.length) / 2));
    return [".---------.", `|${' '.repeat(pad)}${label}${' '.repeat(9 - pad - label.length)}|`, "|  .....  |", "`---------'"].join('\n');
  }
  const rows = ART[key] ?? ART.chip;
  const wide = Math.max(...rows.map((r) => r.length));
  return rows.map((r) => r.padEnd(wide)).join('\n');
};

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
  const brand = BRANDS[name];
  let art: ReactNode;
  if (name === 'opa') art = <img src={opa} alt="" width={size * 0.66} height={size * 0.66} />;
  else if (brand) {
    const [Mark, color] = brand;
    art = <Mark size={size * 0.54} color={color ?? 'var(--pi-ink)'} />;
  } else {
    const key = BY_NAME[name] ?? BY_KIND[kind] ?? 'chip';
    art = <pre className="pi-ascii" style={{ fontSize: size * 0.17 }}>{ascii(key, FILES[name])}</pre>;
  }
  return <span className="pi" aria-hidden="true" style={{ width: size, height: size, borderRadius: size * 0.18 }}>{art}</span>;
}
