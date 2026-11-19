// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Box, Card, CardContent, Chip, Divider, Link, ListingTable, Skeleton, Stack, TextField, Typography,
} from '@wso2/oxygen-ui';
import { Network } from '@wso2/oxygen-ui-icons-react';
import { useMemo, useState } from 'react';
import { useApi, useLive } from '../api';
import { Accent, Page, Stat, matches, useGo } from '../ui';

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
  const DocLink = ({ id }: { id: string }) => (
    <Link component="button" variant="body2" onClick={() => setFocus(id)} sx={{ textAlign: 'left' }}>{titles.get(id) ?? id}</Link>
  );
  const focused = focus ? docs.find((d) => d.document_id === focus) : undefined;

  return (
    <Page title="Knowledge Graph" icon={<Network size={22} />}
      description="Documents, the entities found in them, and how they link, as the signed-in principal may see them. Updates arrive live.">
      {view.error && <Alert severity="error">{view.error}</Alert>}
      {!g && !view.error && <Skeleton variant="rounded" height={320} />}
      {g && docs.length === 0 && (
        <ListingTable.Container>
          <ListingTable.EmptyState illustration={<Accent><Network size={64} /></Accent>} title="Nothing this principal may read"
            description="Sign in with a token that can read spaces, or add documents to a space." />
        </ListingTable.Container>
      )}
      {g && docs.length > 0 && (
        <>
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
            <Stat label="Documents" value={docs.length} icon={<Network size={18} />} />
            <Stat label="Sections" value={sections} icon={<Network size={18} />} />
            <Stat label="Entities" value={g.entities.length} icon={<Network size={18} />} />
            <Stat label="Links" value={g.links.length} icon={<Network size={18} />} />
          </Box>
          {focused && (
            <Card variant="outlined">
              <CardContent>
                <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 2, flexWrap: 'wrap' }}>
                  <Typography variant="h6">{focused.title || focused.document_id}</Typography>
                  <Stack direction="row" spacing={2}>
                    <Link component="button" variant="body2" onClick={() => open(focused.document_id)}>Open document</Link>
                    <Link component="button" variant="body2" onClick={() => setFocus(null)}>Close</Link>
                  </Stack>
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{focused.document_id}</Typography>
                <Divider sx={{ my: 1.5 }} />
                <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr 1fr' } }}>
                  <Facet title="Links to">{out(focused.document_id).map((id) => <DocLink key={id} id={id} />)}</Facet>
                  <Facet title="Linked from">{into(focused.document_id).map((id) => <DocLink key={id} id={id} />)}</Facet>
                  <Facet title="Entities">
                    {entitiesOf(focused.document_id).map((e) => <Chip key={e} size="small" label={e} onClick={() => setSearch(e)} />)}
                  </Facet>
                </Box>
                <Typography variant="subtitle2" sx={{ mt: 2 }}>Sections</Typography>
                {focused.sections.map((s) => (
                  <Typography key={s.chunk_id} variant="body2" color="text.secondary">
                    {s.heading_path.join(' › ') || '(untitled)'} · {s.tokens} tokens
                  </Typography>
                ))}
              </CardContent>
            </Card>
          )}
          {g.entities.length > 0 && (
            <Card variant="outlined">
              <CardContent>
                <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1 }}>Entities</Typography>
                <TextField size="small" placeholder="Filter entities and documents" value={search} onChange={(e) => setSearch(e.target.value)}
                  sx={{ mb: 1.5, maxWidth: 360 }} fullWidth />
                <Stack divider={<Divider flexItem />}>
                  {g.entities.filter((e) => matches(search, e.entity, ...e.documents.map((d) => titles.get(d)))).map((e) => (
                    <Stack key={e.entity} direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ py: 1 }}>
                      <Typography variant="body2" sx={{ minWidth: 200, fontWeight: 500 }}>{e.entity}</Typography>
                      <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 2 }}>
                        {e.documents.map((d) => <DocLink key={d} id={d} />)}
                      </Stack>
                    </Stack>
                  ))}
                </Stack>
              </CardContent>
            </Card>
          )}
          {g.spaces.filter((s) => s.documents.length).map((s) => (
            <Card key={s.space_id} variant="outlined">
              <CardContent>
                <Typography variant="subtitle1" fontWeight={600}>{s.name}</Typography>
                <Stack divider={<Divider flexItem />}>
                  {s.documents.filter((d) => matches(search, d.title, d.document_id, ...entitiesOf(d.document_id))).map((d) => (
                    <Stack key={d.document_id} direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ py: 1, alignItems: { sm: 'center' } }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}><DocLink id={d.document_id} /></Box>
                      <Typography variant="caption" color="text.secondary">
                        {d.sections.length} sections · {out(d.document_id).length} out · {into(d.document_id).length} in
                      </Typography>
                    </Stack>
                  ))}
                </Stack>
              </CardContent>
            </Card>
          ))}
        </>
      )}
    </Page>
  );
}

function Facet({ title, children }: { title: string; children: React.ReactNode[] }) {
  return (
    <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
      <Typography variant="subtitle2">{title}</Typography>
      {children.length ? children : <Typography variant="body2" color="text.secondary">None</Typography>}
    </Stack>
  );
}
