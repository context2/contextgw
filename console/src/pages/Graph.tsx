// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Card, Divider, Grid, Input, Skeleton, Space, Tag, Typography,
} from '@arco-design/web-react';
import { Network } from '../icons';
import { type ButtonHTMLAttributes, Fragment, type ReactNode, useMemo, useState } from 'react';
import { useApi, useLive } from '../api';
import { ACCENT, EmptyBlock, Page, Stat, matches, useGo, Meta } from '../ui';

interface Doc {
  document_id: string; title: string | null; source_url?: string | null; last_updated?: string | null;
  sections: { chunk_id: string; tokens: number; heading_path: string[] }[];
}
interface Graph {
  spaces: { space_id: string; name: string; documents: Doc[] }[];
  entities: { entity: string; documents: string[] }[];
  links: { from: string; to: string }[];
}

const muted = { color: 'var(--color-text-2)' } as const;

function LinkButton({ style, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} style={{
      padding: 0, border: 0, background: 'none', font: 'inherit', fontSize: 14, color: ACCENT, cursor: 'pointer',
      textAlign: 'left', ...style,
    }} />
  );
}

function Divided({ children }: { children: ReactNode[] }) {
  return (
    <div>
      {children.map((child, i) => (
        <Fragment key={i}>{i > 0 && <Divider style={{ margin: 0 }} />}{child}</Fragment>
      ))}
    </div>
  );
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
    <LinkButton onClick={() => setFocus(id)}>{titles.get(id) ?? id}</LinkButton>
  );
  const focused = focus ? docs.find((d) => d.document_id === focus) : undefined;

  return (
    <Page title="Graph" icon={<Network size={22} />}
      description="Documents, the entities found in them, and how they link, as the signed-in principal may see them. Updates arrive live.">
      {view.error && <Alert type="error" content={view.error} />}
      {!g && !view.error && <Card bordered><Skeleton animation text={{ rows: 8 }} /></Card>}
      {g && docs.length === 0 && (
        <EmptyBlock illustration={<Network size={64} />} title="Nothing this principal may read"
          description="Sign in with a token that can read spaces, or add documents to a space." />
      )}
      {g && docs.length > 0 && (
        <>
          <Grid.Row gutter={[16, 16]}>
            <Grid.Col xs={12} md={6}><Stat label="Documents" value={docs.length} icon={<Network size={18} />} /></Grid.Col>
            <Grid.Col xs={12} md={6}><Stat label="Sections" value={sections} icon={<Network size={18} />} /></Grid.Col>
            <Grid.Col xs={12} md={6}><Stat label="Entities" value={g.entities.length} icon={<Network size={18} />} /></Grid.Col>
            <Grid.Col xs={12} md={6}><Stat label="Links" value={g.links.length} icon={<Network size={18} />} /></Grid.Col>
          </Grid.Row>
          {focused && (
            <Card bordered>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16, flexWrap: 'wrap' }}>
                <Typography.Title heading={6} style={{ margin: 0 }}>{focused.title || focused.document_id}</Typography.Title>
                <Space size={16}>
                  <LinkButton onClick={() => open(focused.document_id)}>Open document</LinkButton>
                  <LinkButton onClick={() => setFocus(null)}>Close</LinkButton>
                </Space>
              </div>
              <span style={{ ...muted, fontSize: 12, fontFamily: 'var(--cx-mono)' }}>{focused.document_id}</span>
              <Divider style={{ margin: '12px 0' }} />
              <Grid.Row gutter={[16, 16]}>
                <Grid.Col xs={24} md={8}>
                  <Facet title="Links to">{out(focused.document_id).map((id) => <DocLink key={id} id={id} />)}</Facet>
                </Grid.Col>
                <Grid.Col xs={24} md={8}>
                  <Facet title="Linked from">{into(focused.document_id).map((id) => <DocLink key={id} id={id} />)}</Facet>
                </Grid.Col>
                <Grid.Col xs={24} md={8}>
                  <Facet title="Entities">
                    {entitiesOf(focused.document_id).map((e) => (
                      <Tag key={e} size="small" role="button" tabIndex={0} style={{ cursor: 'pointer' }}
                        onClick={() => setSearch(e)}
                        onKeyDown={(ev) => {
                          if (ev.key !== 'Enter' && ev.key !== ' ') return;
                          ev.preventDefault();
                          setSearch(e);
                        }}>
                        {e}
                      </Tag>
                    ))}
                  </Facet>
                </Grid.Col>
              </Grid.Row>
              <div style={{ fontWeight: 500, fontSize: 14, marginTop: 16 }}>Sections</div>
              {focused.sections.map((s) => (
                <div key={s.chunk_id} style={{ ...muted, fontSize: 14 }}>
                  <Meta items={[s.heading_path.join(' › ') || '(untitled)', `${s.tokens} tokens`]} />
                </div>
              ))}
            </Card>
          )}
          {g.entities.length > 0 && (
            <Card bordered>
              <div style={{ fontWeight: 600, fontSize: 16, marginBottom: 8 }}>Entities</div>
              <Input allowClear placeholder="Filter entities and documents" value={search} onChange={setSearch}
                aria-label="Filter entities and documents" style={{ marginBottom: 12, maxWidth: 360 }} />
              <Divided>
                {g.entities.filter((e) => matches(search, e.entity, ...e.documents.map((d) => titles.get(d)))).map((e) => (
                  <div key={e.entity} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', padding: '8px 0' }}>
                    <span style={{ minWidth: 200, fontWeight: 500, fontSize: 14 }}>{e.entity}</span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 16 }}>
                      {e.documents.map((d) => <DocLink key={d} id={d} />)}
                    </div>
                  </div>
                ))}
              </Divided>
            </Card>
          )}
          {g.spaces.filter((s) => s.documents.length).map((s) => (
            <Card key={s.space_id} bordered>
              <div style={{ fontWeight: 600, fontSize: 16 }}>{s.name}</div>
              <Divided>
                {s.documents.filter((d) => matches(search, d.title, d.document_id, ...entitiesOf(d.document_id))).map((d) => (
                  <div key={d.document_id} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', padding: '8px 0', alignItems: 'center' }}>
                    <div style={{ flex: 1, minWidth: 0 }}><DocLink id={d.document_id} /></div>
                    <span style={{ ...muted, fontSize: 12 }}>
                      <Meta items={[`${d.sections.length} sections`, `${out(d.document_id).length} links out`, `${into(d.document_id).length} links in`]} />
                    </span>
                  </div>
                ))}
              </Divided>
            </Card>
          ))}
        </>
      )}
    </Page>
  );
}

function Facet({ title, children }: { title: string; children: ReactNode[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
      <div style={{ fontWeight: 500, fontSize: 14 }}>{title}</div>
      {children.length ? children : <span style={{ ...muted, fontSize: 14 }}>None</span>}
    </div>
  );
}
