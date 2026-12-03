// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Anchor, Badge, Button, Card, Drawer, Group, SimpleGrid, Skeleton, Stack, Text, TextInput } from '@mantine/core';
import { Network, Search } from '../icons';
import { type ReactNode, useMemo, useState } from 'react';
import { useApi, useLive } from '../api';
import { EmptyBlock, ErrorBlock, Meta, Page, Section, Stat, matches, useGo } from '../ui';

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

  return (
    <Page title="Graph" description="Documents, their entities and links, as you may see them.">
      {view.error && <ErrorBlock error={view.error} />}
      {!g && !view.error && <Skeleton height={280} radius="md" />}
      {g && docs.length === 0 && (
        <EmptyBlock icon={<Network size={18} />} title="Nothing readable" description="Add documents to a space you can read." />
      )}
      {g && docs.length > 0 && (
        <>
          <SimpleGrid cols={{ base: 2, md: 4 }} spacing="md">
            <Stat label="Documents" value={docs.length.toLocaleString()} />
            <Stat label="Sections" value={sections.toLocaleString()} />
            <Stat label="Entities" value={g.entities.length.toLocaleString()} />
            <Stat label="Links" value={g.links.length.toLocaleString()} />
          </SimpleGrid>
          <TextInput leftSection={<Search size={14} />} placeholder="Filter entities and documents" value={search} maw={360}
            aria-label="Filter entities and documents" onChange={(e) => setSearch(e.currentTarget.value)} />
          {entities.length > 0 && (
            <Section card={false} title="Entities">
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
          {g.spaces.filter((s) => s.documents.length).map((s) => (
            <Section key={s.space_id} card={false} title={s.name}>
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
              <Button size="xs" variant="default" onClick={() => open(focused.document_id)}>Open document</Button>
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
