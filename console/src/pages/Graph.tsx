// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Anchor, Badge, Button, Card, Chip, Drawer, Group, SegmentedControl, Skeleton, Stack, Text, TextInput } from '@mantine/core';
import { Search } from '../icons';
import { type ReactNode, useMemo, useState } from 'react';
import { useApi, useLive } from '../api';
import { type GraphEdge, type GraphNode, NetworkGraph } from '../ui/NetworkGraph';
import { EmptyBlock, ErrorBlock, Meta, Page, Section, Summary, matches, useGo } from '../ui';
import { RailIcon } from '../ui/RailIcon';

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
  const [focus, setFocus] = useState<string | null>(null);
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
  const DocLink = ({ id }: { id: string }) => <Anchor size="sm" component="button" type="button" onClick={() => setFocus(id)}>{titles.get(id) ?? id}</Anchor>;
  const focused = focus ? docs.find((d) => d.document_id === focus) : undefined;
  const entities = g?.entities.filter((e) => matches(search, e.entity, ...e.documents.map((d) => titles.get(d)))) ?? [];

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
    if (node.kind === 'document') setFocus(key);
    else if (node.kind === 'space') go('spaces', key);
    else if (node.kind === 'entity') setSearch(key);
    else setFocus(docs.find((d) => d.sections.some((c) => c.chunk_id === key))?.document_id ?? null);
  };

  return (
    <Page title="Graph" description="Documents, their entities and links, as you may see them.">
      {view.error && <ErrorBlock error={view.error} />}
      {!g && !view.error && <Skeleton height={280} radius="md" />}
      {g && docs.length === 0 && (
        <EmptyBlock icon={<RailIcon name="graph" />} title="Nothing readable" description="Add documents to a space you can read." />
      )}
      {g && docs.length > 0 && (
        <>
          <Summary items={[
            { label: 'Documents', info: 'Documents you may read.', value: docs.length.toLocaleString() },
            { label: 'Sections', info: 'Passages those documents are split into.', value: sections.toLocaleString() },
            { label: 'Entities', info: 'Names found across documents.', value: g.entities.length.toLocaleString() },
            { label: 'Links', info: 'Links from one document to another.', value: g.links.length.toLocaleString() },
          ]} />
          <Group justify="space-between" gap="md">
            <Group gap="md">
              <TextInput leftSection={<Search size={14} />} placeholder="Filter entities and documents" value={search} w={320} maw="100%"
                aria-label="Filter entities and documents" onChange={(e) => setSearch(e.currentTarget.value)} />
              {mode === 'graph' && (
                <Chip.Group multiple value={shown} onChange={setShown}>
                  <Group gap={8}><Chip value="section">Sections</Chip><Chip value="entity">Entities</Chip></Group>
                </Chip.Group>
              )}
            </Group>
            <SegmentedControl value={mode} onChange={setMode} aria-label="View"
              data={[{ value: 'graph', label: 'Graph' }, { value: 'list', label: 'List' }]} />
          </Group>
          {mode === 'graph' && (
            <div>
              <NetworkGraph nodes={nodes} edges={edges} matched={matched} selected={focus ? `document:${focus}` : null} onSelect={select} />
              <div className="legend net-legend">
                {(['space', 'document', 'section', 'entity'] as const).map((k) => (
                  <span key={k}><i className="net-key" data-kind={k} />{k.charAt(0).toUpperCase() + k.slice(1)}</span>
                ))}
                <span><i className="net-line" />Link</span>
              </div>
            </div>
          )}
          {mode === 'list' && entities.length > 0 && (
            <Section title="Entities">
              <div className="table-wrap">
                {entities.map((e) => (
                  <Group key={e.entity} className="row-divided" px="md" py={10} gap="md" align="flex-start" wrap="nowrap">
                    <Text size="sm" fw={500} w={200} style={{ flexShrink: 0 }}>{e.entity}</Text>
                    <Group gap="md">{e.documents.map((d) => <DocLink key={d} id={d} />)}</Group>
                  </Group>
                ))}
              </div>
            </Section>
          )}
          {mode === 'list' && g.spaces.filter((s) => s.documents.length).map((s) => (
            <Section key={s.space_id} title={s.name}>
              <div className="table-wrap">
                {s.documents.filter((d) => matches(search, d.title, d.document_id, ...entitiesOf(d.document_id))).map((d) => (
                  <Group key={d.document_id} className="row-divided" px="md" py={10} justify="space-between" wrap="nowrap">
                    <DocLink id={d.document_id} />
                    <Meta items={[`${d.sections.length} sections`, `${out(d.document_id).length} out`, `${into(d.document_id).length} in`]} />
                  </Group>
                ))}
              </div>
            </Section>
          ))}
        </>
      )}
      <Drawer opened={!!focused} onClose={() => setFocus(null)} title={focused?.title || focused?.document_id} size="md">
        {focused && (
          <Stack gap="lg">
            <Group justify="space-between">
              <Text size="xs" c="dimmed" className="mono">{focused.document_id}</Text>
              <Button variant="default" onClick={() => open(focused.document_id)}>Open document</Button>
            </Group>
            <Facet title="Links to">{out(focused.document_id).map((id) => <DocLink key={id} id={id} />)}</Facet>
            <Facet title="Linked from">{into(focused.document_id).map((id) => <DocLink key={id} id={id} />)}</Facet>
            <Facet title="Entities">
              {entitiesOf(focused.document_id).map((e) => (
                <Badge key={e} color="gray" style={{ cursor: 'pointer' }} onClick={() => { setSearch(e); setFocus(null); }}>{e}</Badge>
              ))}
            </Facet>
            <Facet title="Sections">
              {focused.sections.map((s) => (
                <Card key={s.chunk_id} padding="xs" withBorder={false} bg="transparent">
                  <Meta items={[s.heading_path.join(' › ') || 'Untitled', `${s.tokens} tokens`]} />
                </Card>
              ))}
            </Facet>
          </Stack>
        )}
      </Drawer>
    </Page>
  );
}

function Facet({ title, children }: { title: string; children: ReactNode[] }) {
  return (
    <div>
      <Text size="xs" c="dimmed" mb={6}>{title}</Text>
      <Group gap="sm">{children.length ? children : <Text size="sm" c="dimmed">None</Text>}</Group>
    </div>
  );
}
