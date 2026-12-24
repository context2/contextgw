// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A small safe renderer for SKILL.md: headings, lists, code and links become elements, and nothing is ever raw HTML.
import { Anchor, Code, List, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';
import { CodeBlock } from '../../ui';

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g;
const SAFE = /^https?:\/\//i;

// Inline marks: code, bold and links to web addresses; any other link stays plain text
function inline(text: string): ReactNode[] {
  return text.split(INLINE).filter(Boolean).map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <Code key={i}>{part.slice(1, -1)}</Code>;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <b key={i}>{part.slice(2, -2)}</b>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link && SAFE.test(link[2])) return <Anchor key={i} href={link[2]} target="_blank" rel="noopener noreferrer" size="sm">{link[1]}</Anchor>;
    return link ? link[1] : part;
  });
}

type Block = { kind: 'h'; level: number; text: string } | { kind: 'p'; text: string } | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'code'; text: string } | { kind: 'table'; head: string[]; rows: string[][] };

function blocks(source: string): Block[] {
  const out: Block[] = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const number = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (line.startsWith('```')) {
      const body: string[] = [];
      while (++i < lines.length && !lines[i].startsWith('```')) body.push(lines[i]);
      out.push({ kind: 'code', text: body.join('\n') });
    } else if (line.trim().startsWith('|') && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1] ?? '')) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim().startsWith('|')) rows.push(cells(lines[j++]));
      out.push({ kind: 'table', head: cells(line), rows });
      i = j - 1;
    } else if (heading) {
      out.push({ kind: 'h', level: heading[1].length, text: heading[2] });
    } else if (bullet || number) {
      const kind = bullet ? 'ul' : 'ol';
      const last = out[out.length - 1];
      const text = (bullet ?? number)![1];
      if (last?.kind === kind) last.items.push(text); else out.push({ kind, items: [text] });
    } else if (line.trim()) {
      const last = out[out.length - 1];
      if (last?.kind === 'p' && lines[i - 1]?.trim()) last.text += ` ${line.trim()}`; else out.push({ kind: 'p', text: line.trim() });
    }
  }
  return out;
}

export function Markdown({ source }: { source: string }) {
  return (
    <div className="skill-md">
      {blocks(source).map((b, i) => {
        if (b.kind === 'h') return <Title key={i} order={Math.min(6, b.level + 2) as 3 | 4 | 5 | 6} mt="md" mb={4}>{inline(b.text)}</Title>;
        if (b.kind === 'code') return <CodeBlock key={i} code={b.text} style={{ marginBottom: 12 }} />;
        if (b.kind === 'table') {
          return (
            <div key={i} className="skill-table"><table>
              <thead><tr>{b.head.map((h, n) => <th key={n} scope="col">{inline(h)}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, n) => <tr key={n}>{r.map((c, m) => <td key={m}>{inline(c)}</td>)}</tr>)}</tbody>
            </table></div>
          );
        }
        if (b.kind === 'p') return <Text key={i} size="sm" mb="xs">{inline(b.text)}</Text>;
        return <List key={i} size="sm" type={b.kind === 'ol' ? 'ordered' : 'unordered'} mb="xs">{b.items.map((t, n) => <List.Item key={n}>{inline(t)}</List.Item>)}</List>;
      })}
    </div>
  );
}
