// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Box, Button, Chip, FormLabel, Grid, Table, TableBody, TableCell, TableHead, TableRow, TextField,
} from '@wso2/oxygen-ui';
import { type FormEvent, useState } from 'react';
import { type AuditRecord, useApi } from '../api';
import { Loaded, Page, Section, when } from '../ui';

/** The newest audit records: who called what, which spaces and documents it touched, and each policy decision. */
export default function Audit() {
  const [filter, setFilter] = useState({ agent: '', op: '' });
  const [applied, setApplied] = useState(filter);
  const query = new URLSearchParams({ limit: '100', ...Object.fromEntries(Object.entries(applied).filter(([, v]) => v)) });
  const records = useApi<{ records: AuditRecord[] }>(`/admin/audit?${query}`);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    setApplied(filter);
  };

  return (
    <Page title="Audit log" subtitle="Every request, including denials. Content, queries and tokens are never logged.">
      <Box component="form" onSubmit={apply}>
        <Grid container spacing={2} sx={{ alignItems: 'flex-end' }}>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <FormLabel htmlFor="agent">Agent (optional)</FormLabel>
            <TextField id="agent" fullWidth placeholder="e.g. dev-assistant" value={filter.agent}
              onChange={(e) => setFilter({ ...filter, agent: e.target.value })} />
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <FormLabel htmlFor="op">Operation (optional)</FormLabel>
            <TextField id="op" fullWidth placeholder="e.g. search" value={filter.op}
              onChange={(e) => setFilter({ ...filter, op: e.target.value })} />
          </Grid>
          <Grid size={{ xs: 12, xl: 4 }}>
            <Button type="submit" variant="outlined">Filter</Button>
          </Grid>
        </Grid>
      </Box>
      <Loaded state={records}>
        {(r) => (
          <Section title={`${r.records.length} records`}>
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Time</TableCell><TableCell>Agent</TableCell><TableCell>User</TableCell>
                    <TableCell>Operation</TableCell><TableCell>Spaces</TableCell><TableCell>Documents</TableCell>
                    <TableCell>Result</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {r.records.map((rec) => (
                    <TableRow key={rec.request_id}>
                      <TableCell>{when(rec.ts)}</TableCell>
                      <TableCell>{rec.agent}</TableCell>
                      <TableCell>{rec.user ?? '—'}</TableCell>
                      <TableCell>{rec.op}</TableCell>
                      <TableCell>{rec.spaces.join(', ') || '—'}</TableCell>
                      <TableCell>{rec.document_ids.length}</TableCell>
                      <TableCell>
                        {rec.error ? <Chip size="small" color="error" label={rec.error} />
                          : <Chip size="small" color="success" label="ok" />}
                        {rec.policy?.deny.map((d) => (
                          <Chip key={d} size="small" variant="outlined" label={`denied ${d}`} sx={{ ml: 0.5 }} />
                        ))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </Section>
        )}
      </Loaded>
    </Page>
  );
}
