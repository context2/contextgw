// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Laid out like Agent Manager's organisation overview: a greeting, resource cards, then lists of what is there.
import {
  Alert, Box, ButtonBase, Card, Divider, PageContent, Skeleton, Stack, Typography,
} from '@wso2/oxygen-ui';
import { ArrowRight, Boxes, Database, ScrollText, ShieldCheck, Store } from '@wso2/oxygen-ui-icons-react';
import type { ReactNode } from 'react';
import { type AuditRecord, type Guardrails, type Modules, type Status, useApi, useLive } from '../api';
import { IconTile, ACCENT, tint, Accent, TimeAgo, useGo, useTitle } from '../ui';

export default function Overview() {
  const status = useApi<Status>('/admin/status');
  const guardrails = useApi<Guardrails>('/admin/console/guardrails');
  const modules = useApi<Modules>('/admin/console/modules');
  const audit = useApi<{ records: AuditRecord[] }>('/admin/audit?limit=5');
  const go = useGo();
  useTitle('Overview');
  useLive(() => {
    status.refresh();
    audit.refresh();
  });
  const spaces = status.data?.spaces ?? [];

  return (
    <PageContent fullWidth>
      <Stack spacing={{ xs: 3, md: 4 }}>
        <Stack spacing={1}>
          <Typography variant="h1" component="h1" sx={{ fontWeight: 600 }}>
            Hello, <Box component="span" sx={{ color: ACCENT }}>admin</Box>
          </Typography>
          <Typography variant="body1" color="text.secondary">
            Serve permission-aware, cited context to your agents over MCP, REST or A2A, directly or behind any AI gateway.
          </Typography>
        </Stack>

        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))', xl: 'repeat(4, minmax(0, 1fr))' } }}>
          <ResourceCard icon={<Database size={26} />} title="Spaces" count={status.data?.spaces.length}
            description="Collections your agents search, each with its own access rules and versions."
            action="Manage spaces" onClick={() => go('spaces')} />
          <ResourceCard icon={<ShieldCheck size={26} />} title="Guardrails" count={guardrails.data?.active.length}
            description="Checks every response passes through before an agent sees it."
            action="Configure guardrails" onClick={() => go('guardrails')} />
          <ResourceCard icon={<Boxes size={26} />} title="Modules"
            count={modules.data?.extras.filter((x) => x.installed).length}
            description="Providers, models and extensions installed on this gateway."
            action="Browse modules" onClick={() => go('modules')} />
          <ResourceCard icon={<Store size={26} />} title="Marketplace" count={modules.data?.modules.length}
            description="Every store, connector, parser, guardrail, model and extension CX can run."
            action="Open the marketplace" onClick={() => go('marketplace')} />
        </Box>

        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' } }}>
          <ListCard title="Spaces" count={status.data?.spaces.length} loading={status.loading} error={status.error}
            empty="No spaces are configured." footer="All spaces" onFooter={() => go('spaces')}>
            {spaces.slice(0, 4).map((space) => (
              <Row key={space.space_id} icon={<Database size={20} />} title={space.name ?? space.space_id}
                subtitle={`${space.document_count} documents`} time={space.last_sync?.synced_at}
                onClick={() => go('spaces', space.space_id)} />
            ))}
          </ListCard>
          <ListCard title="Recent activity" loading={audit.loading} error={audit.error}
            empty="Nothing has happened yet." footer="Audit Log" onFooter={() => go('audit')}>
            {(audit.data?.records ?? []).map((record) => (
              <Row key={record.request_id} icon={<ScrollText size={20} />}
                title={`${record.agent} called ${record.op}`}
                subtitle={record.error ? `Failed with ${record.error.replaceAll("_", " ")}` : record.spaces.join(', ') || 'No spaces touched'}
                time={record.ts} />
            ))}
          </ListCard>
        </Box>
      </Stack>
    </PageContent>
  );
}

function ResourceCard(props: {
  icon: ReactNode; title: string; count?: number; description: string; action: string; onClick: () => void;
}) {
  return (
    <Card variant="outlined" sx={{ display: 'flex', flexDirection: 'column', minHeight: { md: 170 } }}>
      <Stack direction="row" spacing={2} sx={{ p: { xs: 2, md: 2.5 }, flex: 1 }}>
        <IconTile size={52}>{props.icon}</IconTile>
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 0.5 }}>
            <Typography variant="h6" component="h2" sx={{ fontWeight: 600 }}>{props.title}</Typography>
            <Divider orientation="vertical" flexItem />
            {props.count === undefined ? <Skeleton variant="text" width={20} />
              : <Typography color="text.secondary">{props.count}</Typography>}
          </Stack>
          <Typography variant="body2" color="text.secondary">{props.description}</Typography>
        </Box>
      </Stack>
      <Footer label={props.action} onClick={props.onClick} />
    </Card>
  );
}

function ListCard(props: {
  title: string; count?: number; loading: boolean; error?: string; empty: string; footer: string; onFooter: () => void;
  children: ReactNode[];
}) {
  return (
    <Card variant="outlined" sx={{ display: 'flex', flexDirection: 'column', minHeight: { md: 360 } }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', px: { xs: 2, md: 2.5 }, py: 2 }}>
        <Typography variant="h5" component="h2" sx={{ fontWeight: 600 }}>{props.title}</Typography>
        {props.count !== undefined && (
          <>
            <Divider orientation="vertical" flexItem />
            <Typography color="text.secondary">{props.count}</Typography>
          </>
        )}
      </Stack>
      <Divider />
      {props.error ? (
        <Box sx={{ p: 2 }}><Alert severity="error">{props.error}</Alert></Box>
      ) : props.loading ? (
        <Stack spacing={1} sx={{ p: 2.5 }}>{[0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={48} />)}</Stack>
      ) : props.children.length === 0 ? (
        <Stack sx={{ alignItems: 'center', justifyContent: 'center', py: 6, flex: 1 }}>
          <Typography variant="body2" color="text.secondary">{props.empty}</Typography>
        </Stack>
      ) : (
        props.children
      )}
      <Box sx={{ mt: 'auto' }}>
        <Footer label={props.footer} onClick={props.onFooter} end />
      </Box>
    </Card>
  );
}

function Row(props: {
  icon: ReactNode; title: string; subtitle: string; time?: string | null; onClick?: () => void;
}) {
  const content = (
    <>
      <IconTile>{props.icon}</IconTile>
      <Box sx={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <Typography variant="subtitle2" noWrap>{props.title}</Typography>
        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{props.subtitle}</Typography>
      </Box>
      <Box sx={{ display: { xs: 'none', sm: 'block' }, color: 'text.secondary', flexShrink: 0 }}>
        <TimeAgo iso={props.time} />
      </Box>
    </>
  );
  const sx = { display: 'flex', alignItems: 'center', gap: 2, px: { xs: 2, md: 2.5 }, py: 1.5, width: '100%' };
  return props.onClick ? (
    <ButtonBase onClick={props.onClick} sx={{ ...sx, justifyContent: 'flex-start', '&:hover': { bgcolor: 'action.hover' } }}>
      {content}
    </ButtonBase>
  ) : <Box sx={sx}>{content}</Box>;
}

/** The action link along a card's bottom edge. */
function Footer({ label, onClick, end }: { label: string; onClick: () => void; end?: boolean }) {
  return (
    <>
      <Divider />
      <Stack component="button" type="button" onClick={onClick} direction="row" spacing={1}
        sx={{
          alignItems: 'center', justifyContent: end ? 'flex-end' : 'space-between', px: { xs: 2, md: 2.5 }, py: 1.5,
          width: '100%', border: 0, bgcolor: 'transparent', color: ACCENT, cursor: 'pointer', font: 'inherit',
          '&:hover': { bgcolor: tint(0.06) },
        }}>
        <Typography variant="subtitle2" color="inherit">{label}</Typography>
        <Accent><ArrowRight size={16} /></Accent>
      </Stack>
    </>
  );
}
