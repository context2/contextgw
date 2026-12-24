// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Select, Text } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../api';
import { CopyButton, EmptyBlock, ErrorBlock, Section } from '../../ui';
import { Loading } from '../../ui/Loading';
import { type SkillDetailData, type SkillVersion, sizeLabel, skillPath } from './types';

const query = () => new URLSearchParams(window.location.search);

// Numbered lines in a scrolling box; the line a finding points at is marked
function Code({ text, line }: { text: string; line: number }) {
  const hit = useRef<HTMLDivElement>(null);
  useEffect(() => { hit.current?.scrollIntoView({ block: 'center' }); }, [text, line]);
  return (
    <div className="skill-view" role="region" aria-label="File contents" tabIndex={0}>
      {text.split('\n').map((l, i) => (
        <div key={i} className="cl" data-hit={i + 1 === line || undefined} ref={i + 1 === line ? hit : undefined}>
          <span className="cn" aria-hidden="true">{i + 1}</span><code>{l || ' '}</code>
        </div>
      ))}
    </div>
  );
}

// A version's files as a list on the left and the open one on the right
export function SkillFiles({ data }: { data: SkillDetailData }) {
  const rows = [...data.versions].sort((a, b) => b.version - a.version);
  const asked = Number(query().get('v')) || undefined;
  const [n, setN] = useState<number>(asked ?? data.skill.latest ?? rows[0]?.version ?? 1);
  const version = useApi<SkillVersion>(skillPath(data.skill.name, `/versions/${n}`));
  const [open, setOpen] = useState<string>(query().get('file') ?? 'SKILL.md');
  const line = Number(query().get('line')) || 0;
  const path = (p: string) => p.split('/').map(encodeURIComponent).join('/');
  const file = useApi<{ content: string; encoding: 'utf-8' | 'base64'; size: number }>(version.data ? skillPath(data.skill.name, `/versions/${n}/files/${path(open)}`) : null);
  const files = [...(version.data?.files ?? [])].sort((a, b) => a.path.localeCompare(b.path));
  const dirs = new Set<string>();
  return (
    <Section title="Files" description={version.data ? `${files.length} files in version ${n}.` : 'The files of a version.'}
      actions={rows.length > 1 ? (
        <Select aria-label="Version" w={130} allowDeselect={false} value={String(n)} data={rows.map((r) => ({ value: String(r.version), label: `Version ${r.version}` }))}
          onChange={(v) => v && setN(Number(v))} />
      ) : undefined}>
      {version.error ? <ErrorBlock error={version.error} onRetry={version.reload} /> : !version.data ? <Loading compact /> : files.length === 0 ? (
        // copy-ok: a version always holds a SKILL.md, so this shows only for a damaged one
        <EmptyBlock art="skills" title="No files" description="This version holds no files." />
      ) : (
        <div className="skill-files">
          <nav className="skill-tree" aria-label="Files">
            {files.map((f) => {
              const parts = f.path.split('/');
              const dir = parts.slice(0, -1).join('/');
              const head = dir && !dirs.has(dir) ? (dirs.add(dir), <div key={`d-${dir}`} className="dir mono">{dir}/</div>) : null;
              return (
                <div key={f.path}>
                  {head}
                  <button type="button" className="skill-file" aria-current={open === f.path || undefined} style={{ paddingLeft: dir ? 22 : 10 }} onClick={() => setOpen(f.path)}>
                    <span className="mono">{parts[parts.length - 1]}</span>
                    <Text size="xs" c="dimmed" component="span">{sizeLabel(f.size)}</Text>
                  </button>
                </div>
              );
            })}
          </nav>
          <div style={{ minWidth: 0 }}>
            <div className="skill-view-head">
              <Text size="sm" fw={600} className="mono" truncate>{open}</Text>
              {file.data?.encoding === 'utf-8' && <CopyButton value={file.data.content} label="Copy" />}
            </div>
            {file.error ? <ErrorBlock error={file.error} onRetry={file.reload} /> : !file.data ? <Loading compact />
              : file.data.encoding === 'base64' ? <Text size="sm" c="dimmed">This is not a text file. It holds {sizeLabel(file.data.size)}.</Text>
                : <Code text={file.data.content} line={line} />}
          </div>
        </div>
      )}
    </Section>
  );
}
