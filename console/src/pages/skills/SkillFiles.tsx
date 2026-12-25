// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ButtonBase } from '@wso2/oxygen-ui';
import { ActionIcon, Group, SegmentedControl, Select, Switch, Text, Tooltip } from '../../ui/kit';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '../../api';
import { AlertCircle, Braces, ChevronDown, ChevronRight, Download, FileText, Folder } from '../../icons';
import { CopyButton, EmptyBlock, ErrorBlock, Section } from '../../ui';
import { Loading } from '../../ui/Loading';
import { bodyOf } from './Editor';
import { Markdown } from './Markdown';
import { type Finding, type SkillDetailData, type SkillFileInfo, type SkillVersion, sizeLabel, skillPath } from './types';

const query = () => new URLSearchParams(window.location.search);
const BIG = 512_000;  // a file over this is not fetched; it is offered as a download
const CODE = /\.(sh|py|js|ts|json|ya?ml|toml|rb|go|rs)$/i;
const plural = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

interface Node { name: string; path: string; file?: SkillFileInfo; kids: Node[] }

// The flat file list as folders and files, folders first
function treeOf(files: SkillFileInfo[]): Node[] {
  const root: Node = { name: '', path: '', kids: [] };
  for (const f of files) {
    let at = root;
    f.path.split('/').forEach((part, i, all) => {
      const path = all.slice(0, i + 1).join('/');
      let next = at.kids.find((k) => k.name === part);
      if (!next) { next = { name: part, path, kids: [], file: i === all.length - 1 ? f : undefined }; at.kids.push(next); }
      at = next;
    });
  }
  const order = (n: Node) => { n.kids.sort((a, b) => Number(!!a.file) - Number(!!b.file) || a.name.localeCompare(b.name)); n.kids.forEach(order); };
  order(root);
  return root.kids;
}

const iconOf = (name: string) => (/\.md$/i.test(name) ? <FileText size={14} /> : CODE.test(name) ? <Braces size={14} /> : <FileText size={14} />);

function download(name: string, content: string, binary: boolean) {
  const bytes = binary ? Uint8Array.from(atob(content), (c) => c.charCodeAt(0)) : new TextEncoder().encode(content);
  const url = URL.createObjectURL(new Blob([bytes]));
  const link = Object.assign(document.createElement('a'), { href: url, download: name.split('/').pop() });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Numbered lines in a scrolling box; a line a scan found something on carries a mark, and the one a link points at is lit
function Code({ text, line, wrap, marks }: { text: string; line: number; wrap: boolean; marks: Map<number, Finding[]> }) {
  const hit = useRef<HTMLDivElement>(null);
  useEffect(() => { hit.current?.scrollIntoView({ block: 'center' }); }, [text, line]);
  const lines = text.replace(/\n$/, '').split('\n');  // the last newline ends a line, it does not start another
  return (
    <div className="skill-view" data-wrap={wrap || undefined} role="region" aria-label="File contents" tabIndex={0}>
      {lines.map((l, i) => {
        const found = marks.get(i + 1);
        return (
          <div key={i} className="cl" data-hit={i + 1 === line || undefined} ref={i + 1 === line ? hit : undefined}>
            <span className="cm">
              {found && <Tooltip label={found.map((f) => f.why).join(' ')} maw={260}><span tabIndex={0} role="img" aria-label={found.map((f) => f.why).join(' ')}><AlertCircle size={13} /></span></Tooltip>}
            </span>
            <span className="cn" aria-hidden="true">{i + 1}</span><code>{l || ' '}</code>
          </div>
        );
      })}
    </div>
  );
}

// A version's files as a tree on the left and the open file on the right
export function SkillFiles({ data }: { data: SkillDetailData }) {
  const rows = [...data.versions].sort((a, b) => b.version - a.version);
  const [n, setN] = useState<number>(Number(query().get('v')) || data.skill.latest || rows[0]?.version || 1);
  const version = useApi<SkillVersion>(skillPath(data.skill.name, `/versions/${n}`));
  const [open, setOpen] = useState<string>(query().get('file') ?? 'SKILL.md');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [wrap, setWrap] = useState(false);
  const [view, setView] = useState('preview');
  const line = Number(query().get('line')) || 0;
  const files = useMemo(() => version.data?.files ?? [], [version.data]);
  const info = files.find((f) => f.path === open);
  const big = (info?.size ?? 0) > BIG;
  const path = (p: string) => p.split('/').map(encodeURIComponent).join('/');
  const file = useApi<{ content: string; encoding: 'utf-8' | 'base64'; size: number }>(
    version.data && info && !big ? skillPath(data.skill.name, `/versions/${n}/files/${path(open)}`) : null);
  const found = useMemo(() => (version.data?.findings ?? []).filter((f) => !f.suppressed), [version.data]);
  const byFile = (p: string) => found.filter((f) => f.file === p);
  const marks = useMemo(() => {
    const m = new Map<number, Finding[]>();
    byFile(open).forEach((f) => m.set(f.line, [...(m.get(f.line) ?? []), f]));
    return m;
  // byFile reads found and open, which are listed
  // oxlint-disable-next-line react/exhaustive-deps
  }, [found, open]);
  const tree = useMemo(() => treeOf(files), [files]);
  const move = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-nav]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    e.preventDefault();
  };
  const show = (nodes: Node[], depth: number): React.ReactNode => nodes.map((k) => {
    if (!k.file) {
      const shut = closed.has(k.path);
      return (
        <div key={k.path}>
          <ButtonBase disableRipple data-nav className="skill-file dir" style={{ paddingLeft: 10 + depth * 14 }} aria-expanded={!shut}
            onClick={() => setClosed((c) => { const x = new Set(c); if (!x.delete(k.path)) x.add(k.path); return x; })}>
            {shut ? <ChevronRight size={12} /> : <ChevronDown size={12} />}<Folder size={14} /><span className="mono">{k.name}</span>
          </ButtonBase>
          {!shut && show(k.kids, depth + 1)}
        </div>
      );
    }
    const flagged = byFile(k.path);
    return (
      <ButtonBase disableRipple key={k.path} data-nav className="skill-file" aria-current={open === k.path || undefined} style={{ paddingLeft: 26 + depth * 14 }}
        onClick={() => setOpen(k.path)}>
        {iconOf(k.name)}<span className="mono">{k.name}</span>
        {flagged.length > 0 && <Tooltip label={`${plural(flagged.length).replace('file', 'finding')}`}><span role="img" aria-label={`${flagged.length} findings`} className="skill-flag"><AlertCircle size={13} /></span></Tooltip>}
        <Text size="xs" c="dimmed" component="span">{sizeLabel(k.file.size)}</Text>
      </ButtonBase>
    );
  });

  const markdown = /\.md$/i.test(open);
  const text = file.data?.encoding === 'utf-8' ? file.data.content : '';
  const body = () => {
    if (!info) return <Text size="sm" c="dimmed">Pick a file to read it.</Text>;
    if (big || file.data?.encoding === 'base64') {
      return (
        <div className="skill-note">
          <Text size="sm">{big ? 'Large file' : 'Binary file'}, {sizeLabel(info.size)}. Download to view.</Text>
        </div>
      );
    }
    if (file.error) return <ErrorBlock error={file.error} onRetry={file.reload} />;
    if (!file.data) return <Loading compact />;
    return markdown && view === 'preview'
      ? <div className="skill-view skill-preview"><Markdown source={bodyOf(text)} /></div>
      : <Code text={text} line={line} wrap={wrap} marks={marks} />;
  };
  const lineCount = text ? text.replace(/\n$/, '').split('\n').length : 0;

  return (
    <Section title="Files"
      actions={(
        <Group gap={10}>
          {version.data && <Text size="sm" c="dimmed">{plural(files.length)}</Text>}
          {rows.length > 1 && (
            <Select aria-label="Version" w={130} value={String(n)} data={rows.map((r) => ({ value: String(r.version), label: `Version ${r.version}` }))}
              onChange={(v) => { if (v) { setN(Number(v)); setOpen('SKILL.md'); } }} />
          )}
        </Group>
      )}>
      {version.error ? <ErrorBlock error={version.error} onRetry={version.reload} /> : !version.data ? <Loading compact /> : files.length === 0 ? (
        // copy-ok: a version always holds a SKILL.md, so this shows only for a damaged one
        <EmptyBlock art="skills" title="No files" description="This version holds no files." />
      ) : (
        <div className="skill-files">
          {/* Up and down move between the tree's buttons; each button works on its own too */}
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
          <nav className="skill-tree" aria-label="Files" onKeyDown={move}>{show(tree, 0)}</nav>
          <Select className="skill-select" aria-label="File" value={open} data={files.map((f) => ({ value: f.path, label: f.path }))}
            onChange={(v) => v && setOpen(v)} />
          <div className="skill-pane">
            <div className="skill-view-head">
              <div style={{ minWidth: 0 }}>
                <Text size="sm" fw={600} className="mono" truncate>{open}</Text>
                {info && <Text size="xs" c="dimmed">{sizeLabel(info.size)}{lineCount ? `, ${plural(lineCount).replace('file', 'line')}` : ''}</Text>}
              </div>
              <Group gap={8} wrap="nowrap">
                {markdown && <SegmentedControl size="xs" value={view} onChange={setView} aria-label="View" data={[{ value: 'preview', label: 'Preview' }, { value: 'source', label: 'Source' }]} />}
                {!(markdown && view === 'preview') && !big && text && <Switch size="xs" label="Wrap" checked={wrap} onChange={(e) => setWrap(e.currentTarget.checked)} />}
                {text && <CopyButton value={text} label="Copy" />}
                {info && file.data && (
                  <Tooltip label="Download file">
                    <ActionIcon aria-label="Download file" onClick={() => download(open, file.data!.content, file.data!.encoding === 'base64')}><Download size={14} /></ActionIcon>
                  </Tooltip>
                )}
              </Group>
            </div>
            {body()}
          </div>
        </div>
      )}
    </Section>
  );
}
