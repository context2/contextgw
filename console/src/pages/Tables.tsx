// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, ListingTable, Paper, Skeleton, Stack, Tab, Table,
  TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField, Typography,
} from '@wso2/oxygen-ui';
import { Play, Sheet } from '@wso2/oxygen-ui-icons-react';
import { type FormEvent, useState } from 'react';
import { api, useApi } from '../api';
import { Accent, Page } from '../ui';

interface TableInfo { table: string; space_id: string; document_id?: string; columns: { name: string; example?: string }[] }
interface Rows { columns: string[]; rows: unknown[][]; truncated?: boolean; sql?: string }

export default function TablesPage() {
  const view = useApi<{ tables: TableInfo[] }>('/tables');
  const [tab, setTab] = useState<'sql' | 'ask'>('sql');
  const [text, setText] = useState('');
  const [out, setOut] = useState<Rows | null>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  const run = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || running) return;
    setRunning(true);
    setError('');
    try {
      setOut(tab === 'sql' ? await api<Rows>('/tables/query', 'POST', { sql: text })
        : await api<Rows>('/tables/ask', 'POST', { question: text }));
    } catch (err) {
      setError((err as Error).message);
      setOut(null);
    } finally {
      setRunning(false);
    }
  };
  const tables = view.data?.tables ?? [];

  return (
    <Page title="Tables" icon={<Sheet size={22} />}
      description="CSV files in your spaces, as read-only SQL tables. Queries run as the signed-in principal, so only tables it may read appear.">
      {view.error && <Alert severity="error">{view.error}</Alert>}
      {!view.data && !view.error && <Skeleton variant="rounded" height={160} />}
      {view.data && tables.length === 0 && (
        <ListingTable.Container>
          <ListingTable.EmptyState illustration={<Accent><Sheet size={64} /></Accent>} title="No tables this principal may read"
            description="Add a CSV file to a space, or sign in with a token that can read the spaces that have them." />
        </ListingTable.Container>
      )}
      {tables.length > 0 && (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr', lg: '1fr 1fr 1fr' } }}>
          {tables.map((t) => (
            <Card key={t.table} variant="outlined">
              <CardContent>
                <Typography variant="subtitle1" fontWeight={600} sx={{ fontFamily: 'monospace' }}>{t.table}</Typography>
                <Typography variant="caption" color="text.secondary">Space: {t.space_id}</Typography>
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
                  {t.columns.map((c) => <Chip key={c.name} size="small" variant="outlined" label={c.name} title={c.example ? `e.g. ${c.example}` : undefined} />)}
                </Stack>
                <Button size="small" sx={{ mt: 1 }} onClick={() => { setTab('sql'); setText(`SELECT * FROM ${t.table} LIMIT 20`); }}>
                  Query this table
                </Button>
              </CardContent>
            </Card>
          ))}
        </Box>
      )}
      {tables.length > 0 && (
        <Card variant="outlined">
          <Tabs value={tab} onChange={(_, v) => { setTab(v); setOut(null); setError(''); }} sx={{ px: 2 }}>
            <Tab value="sql" label="SQL" />
            <Tab value="ask" label="Ask in Words" />
          </Tabs>
          <CardContent component="form" onSubmit={run}>
            <TextField fullWidth multiline minRows={tab === 'sql' ? 3 : 1} value={text} onChange={(e) => setText(e.target.value)}
              placeholder={tab === 'sql' ? 'SELECT … FROM …' : 'e.g. which release had the most incidents?'}
              helperText={tab === 'sql' ? 'One read-only SELECT.' : 'The language model writes the SQL from the visible tables; it needs a provider on the Models page.'}
              slotProps={{ htmlInput: { style: tab === 'sql' ? { fontFamily: 'monospace' } : undefined } }} />
            <Button type="submit" variant="contained" sx={{ mt: 2 }} disabled={!text.trim() || running}
              startIcon={running ? <CircularProgress size={14} color="inherit" /> : <Play size={14} />}>
              {running ? 'Running' : 'Run'}
            </Button>
          </CardContent>
        </Card>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {out && (
        <Stack spacing={1}>
          {out.sql && <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>{out.sql}</Typography>}
          <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 480 }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>{out.columns.map((c) => <TableCell key={c}>{c}</TableCell>)}</TableRow>
              </TableHead>
              <TableBody>
                {out.rows.map((row, i) => (
                  <TableRow key={i}>{row.map((v, j) => <TableCell key={j}>{v === null ? '—' : String(v)}</TableCell>)}</TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Typography variant="caption" color="text.secondary">
            {out.rows.length} {out.rows.length === 1 ? 'row' : 'rows'}{out.truncated ? ', more were left out' : ''}
          </Typography>
        </Stack>
      )}
    </Page>
  );
}
