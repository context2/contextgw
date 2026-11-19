// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Box, Button, Card, CardContent, Chip, FormLabel, Grid, Link, MenuItem, Stack, TextField, Typography,
} from '@wso2/oxygen-ui';
import { type FormEvent, useState } from 'react';
import { api, type Result, useApi } from '../api';
import { Page } from '../ui';

/** Search as the signed-in principal, so it shows exactly what that identity may see, guardrails applied. */
export default function SearchPage() {
  const caps = useApi<{ search: { modes: string[] } }>('/capabilities');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('auto');
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState('');

  const search = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const body = { query, mode: mode === 'auto' ? undefined : mode, top_k: 10 };
      const out = await api<{ results: Result[] }>('/search', 'POST', body);
      setResults(out.results);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Page title="Try search" subtitle="Run a query as the signed-in principal, with its permissions and guardrails.">
      <Box component="form" onSubmit={search}>
        <Grid container spacing={2} sx={{ alignItems: 'flex-end' }}>
          <Grid size={{ xs: 12, xl: 8 }}>
            <FormLabel htmlFor="query">Query</FormLabel>
            <TextField id="query" fullWidth placeholder="e.g. how do I roll back a deployment?" value={query}
              onChange={(e) => setQuery(e.target.value)} />
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 2 }}>
            <FormLabel htmlFor="mode">Mode</FormLabel>
            <TextField id="mode" select fullWidth value={mode} onChange={(e) => setMode(e.target.value)}>
              <MenuItem value="auto">Best available</MenuItem>
              {(caps.data?.search.modes ?? []).map((m) => <MenuItem key={m} value={m}>{m}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 2 }}>
            <Button type="submit" variant="contained" disabled={!query.trim()}>Search</Button>
          </Grid>
        </Grid>
      </Box>
      {error && <Alert severity="error">{error}</Alert>}
      {results?.length === 0 && <Alert severity="info">Nothing this principal may read matches the query.</Alert>}
      {results?.map((r, n) => (
        <Card key={r.chunk_id} variant="outlined">
          <CardContent>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 1 }}>
              <Typography variant="subtitle1">[{n + 1}] {r.metadata.title ?? r.document_id}</Typography>
              <Chip size="small" label={r.space_id} />
              <Chip size="small" variant="outlined" label={`score ${r.score.toFixed(2)}`} />
              {r.flags.map((f) => <Chip key={f} size="small" color="warning" label={f.replaceAll('_', ' ')} />)}
            </Stack>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: 'text.secondary' }}>{r.content}</Typography>
            {r.metadata.source_url && <Link href={r.metadata.source_url} variant="body2">{r.metadata.source_url}</Link>}
          </CardContent>
        </Card>
      ))}
    </Page>
  );
}
