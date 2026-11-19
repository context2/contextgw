// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Chip, Grid, StatCard, Table, TableBody, TableCell, TableHead, TableRow } from '@wso2/oxygen-ui';
import { Activity, Brain, Database, FileText } from '@wso2/oxygen-ui-icons-react';
import { type Health, type Status, useApi } from '../api';
import { Loaded, Page, Section, when } from '../ui';

export default function Overview() {
  const health = useApi<Health>('/health');
  const status = useApi<Status>('/admin/status');
  return (
    <Page title="Overview" subtitle="Health, knowledge spaces and memory at a glance.">
      <Loaded state={status}>
        {(s) => (
          <>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                <StatCard label="Status" value={health.data?.status ?? '…'} icon={<Activity />} iconColor="success" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                <StatCard label="Spaces" value={s.spaces.length} icon={<Database />} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                <StatCard label="Documents" value={s.spaces.reduce((n, sp) => n + sp.document_count, 0)}
                  icon={<FileText />} iconColor="info" />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                <StatCard label="Memories" value={s.memories.reduce((n, m) => n + m.count, 0)} icon={<Brain />}
                  iconColor="secondary" />
              </Grid>
            </Grid>
            <Section title="Spaces">
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Space</TableCell><TableCell>Documents</TableCell>
                    <TableCell>Last updated</TableCell><TableCell>Last sync</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {s.spaces.map((sp) => (
                    <TableRow key={sp.space_id}>
                      <TableCell>{sp.space_id}</TableCell>
                      <TableCell>{sp.document_count}</TableCell>
                      <TableCell>{when(sp.last_updated)}</TableCell>
                      <TableCell>
                        {sp.last_sync?.failed_connectors?.length
                          ? <Chip size="small" color="error" label={`Failed: ${sp.last_sync.failed_connectors.join(', ')}`} />
                          : when(sp.last_sync?.synced_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Section>
            {health.data && (
              <Section title="Components">
                {Object.entries(health.data.components).map(([name, state]) => (
                  <Chip key={name} label={`${name}: ${state}`} sx={{ mr: 1 }} />
                ))}
              </Section>
            )}
          </>
        )}
      </Loaded>
    </Page>
  );
}
