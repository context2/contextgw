// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Button, Chip, Group, SegmentedControl, Text, TextInput } from '../ui/kit';
import { Search } from '../icons';
import { useMemo, useState } from 'react';
import { useApi, useLive } from '../api';
import { type GraphEdge, type GraphNode, NetworkGraph } from '../ui/NetworkGraph';
import { type Column, DataTable, EmptyBlock, ErrorBlock, Page, Section, Summary, matches, useGo } from '../ui';
import { Loading } from '../ui/Loading';

interface Doc {
  document_id: string; title: string | null; source_url?: string | null; last_updated?: string | null;
  sections: { chunk_id: string; tokens: number; heading_path: string[] }[];
}
interface Graph {
  spaces: { space_id: string; name: string; documents: Doc[] }[];
  entities: { entity: string; documents: string[] }[];
  links: { from: string; to: string }[];
}

export default function GraphPage() {
  const view = useApi<Graph>('/graph');
  useLive(view.refresh);
  const go = useGo();
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState('graph');
  const [shown, setShown] = useState<string[]>(['section', 'entity']);
  const g = view.data;

  const titles = useMemo(() => new Map(g?.spaces.flatMap((s) => s.documents.map((d) => [d.document_id, d.title || d.document_id])) ?? []), [g]);
  const spaceOf = useMemo(() => new Map(g?.spaces.flatMap((s) => s.documents.map((d) => [d.document_id, s.space_id])) ?? []), [g]);
  const out = (id: string) => g?.links.filter((l) => l.from === id).map((l) => l.to) ?? [];
  const into = (id: string) => g?.links.filter((l) => l.to === id).map((l) => l.from) ?? [];
  const entitiesOf = (id: string) => g?.entities.filter((e) => e.documents.includes(id)).map((e) => e.entity) ?? [];
  const docs = g?.spaces.flatMap((s) => s.documents) ?? [];
  const sections = docs.reduce((n, d) => n + d.sections.length, 0);

  const open = (id: string) => {
    const space = spaceOf.get(id);
    if (space) go('spaces', `doc:${space}/${id}`);
  };
  const DocLink = ({ id }: { id: string }) => <Anchor size="sm" component="button" type="button" onClick={() => open(id)}>{titles.get(id) ?? id}</Anchor>;
  const entities = g?.entities.filter((e) => matches(search, e.entity, ...e.documents.map((d) => titles.get(d)))) ?? [];

  const entityColumns: Column<Graph['entities'][number]>[] = [
    { key: 'entity', width: '30%', title: 'Entity', render: (e) => <Text size="sm" fw={500}>{e.entity}</Text> },
    { key: 'docs', width: '70%', title: 'Documents', render: (e) => <Group gap="md" py={4}>{e.documents.map((d) => <DocLink key={d} id={d} />)}</Group> },
  ];
  const docColumns: Column<Doc>[] = [
    { key: 'doc', width: '52%', title: 'Document', render: (d) => <DocLink id={d.document_id} /> },
    { key: 'sections', width: '16%', align: 'right', title: 'Sections', render: (d) => d.sections.length },
    { key: 'out', width: '16%', align: 'right', title: 'Links out', render: (d) => out(d.document_id).length },
    { key: 'in', width: '16%', align: 'right', title: 'Links in', render: (d) => into(d.document_id).length },
  ];

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  g?.spaces.filter((s) => s.documents.length).forEach((s) => {
    nodes.push({ id: `space:${s.space_id}`, kind: 'space', label: s.name });
    s.documents.forEach((d) => {
      nodes.push({ id: `document:${d.document_id}`, kind: 'document', label: d.title || d.document_id });
      edges.push({ from: `space:${s.space_id}`, to: `document:${d.document_id}`, kind: 'contains' });
      if (shown.includes('section')) d.sections.forEach((c) => {
        nodes.push({ id: `section:${c.chunk_id}`, kind: 'section', label: c.heading_path[c.heading_path.length - 1] || 'Untitled' });
        edges.push({ from: `document:${d.document_id}`, to: `section:${c.chunk_id}`, kind: 'contains' });
      });
    });
  });
  g?.links.filter((l) => titles.has(l.from) && titles.has(l.to))
    .forEach((l) => edges.push({ from: `document:${l.from}`, to: `document:${l.to}`, kind: 'link' }));
  if (shown.includes('entity')) g?.entities.forEach((e) => {
    nodes.push({ id: `entity:${e.entity}`, kind: 'entity', label: e.entity });
    e.documents.filter((d) => titles.has(d)).forEach((d) => edges.push({ from: `entity:${e.entity}`, to: `document:${d}`, kind: 'mention' }));
  });
  const matched = search.trim() ? new Set(nodes.filter((n) => matches(search, n.label, n.id.slice(n.kind.length + 1))).map((n) => n.id)) : null;
  const select = (node: GraphNode) => {
    const key = node.id.slice(node.kind.length + 1);
    if (node.kind === 'document') open(key);
    else if (node.kind === 'space') go('spaces', key);
    else if (node.kind === 'entity') setSearch(key);
    else open(docs.find((d) => d.sections.some((c) => c.chunk_id === key))?.document_id ?? '');
  };

  return (
    <Page title="Graph" jump={false} description="How your documents connect.">
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {!g && !view.error && <Loading />}
      {g && docs.length === 0 && (
        <EmptyBlock art="graph" title="Nothing to map" description="Add documents to a space."
          action={<Button variant="default" onClick={() => go('spaces')}>Open spaces</Button>} />
      )}
      {g && docs.length > 0 && (
        <>
          <Summary items={[
            { label: 'Documents', info: 'Documents you may read.', value: docs.length.toLocaleString() },
            { label: 'Sections', info: 'Passages those documents are split into.', value: sections.toLocaleString() },
            { label: 'Entities', info: 'Names found across documents.', value: g.entities.length.toLocaleString() },
            { label: 'Links', info: 'Links from one document to another.', value: g.links.length.toLocaleString() },
          ]} />
          <Section title={mode === 'graph' ? 'Map' : 'Entities'} description={mode === 'graph' ? 'Pick a node to open it.' : 'Names found, and where they appear.'}
            actions={<SegmentedControl value={mode} onChange={setMode} aria-label="View" data={[{ value: 'graph', label: 'Graph' }, { value: 'list', label: 'List' }]} />}>
            <Group gap="md">
              <TextInput leftSection={<Search size={16} />} placeholder="Filter entities and documents" value={search} w={320} maw="100%"
                aria-label="Filter entities and documents" onChange={(e) => setSearch(e.currentTarget.value)} />
              {mode === 'graph' && (
                <Chip.Group multiple value={shown} onChange={setShown}>
                  <Group gap={8}><Chip value="section">Sections</Chip><Chip value="entity">Entities</Chip></Group>
                </Chip.Group>
              )}
            </Group>
            {mode === 'graph' && (
              <div>
                <NetworkGraph nodes={nodes} edges={edges} matched={matched} selected={null} onSelect={select} />
                <div className="legend net-legend">
                  {(['space', 'document', 'section', 'entity'] as const).map((k) => (
                    <span key={k}><i className="net-key" data-kind={k} />{k.charAt(0).toUpperCase() + k.slice(1)}</span>
                  ))}
                  <span><i className="net-line" />Link</span>
                </div>
              </div>
            )}
            {mode === 'list' && (entities.length > 0
              ? <DataTable label="Entities" columns={entityColumns} rows={entities} rowKey={(e) => e.entity} />
              : <EmptyBlock art="noMatches" title="No matches" description="Try another filter." action={<Button variant="default" onClick={() => setSearch('')}>Clear filter</Button>} />)}
          </Section>
          {mode === 'list' && g.spaces.filter((s) => s.documents.length).map((s) => {
            const rows = s.documents.filter((d) => matches(search, d.title, d.document_id, ...entitiesOf(d.document_id)));
            return (
              <Section key={s.space_id} title={s.name} description={`${rows.length} of ${s.documents.length} documents shown.`}>
                {rows.length ? <DataTable label={`Documents in ${s.name}`} columns={docColumns} rows={rows} rowKey={(d) => d.document_id} />
                  : <EmptyBlock art="noMatches" title="No matches" description="Try another filter." action={<Button variant="default" onClick={() => setSearch('')}>Clear filter</Button>} />}
              </Section>
            );
          })}
        </>
      )}
    </Page>
  );
}
