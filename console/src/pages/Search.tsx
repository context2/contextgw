// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress, Form, Grid, Link, ListItemText, ListingTable,
  MenuItem, Skeleton, Stack, TextField, Typography,
} from '@wso2/oxygen-ui';
import { Search } from '@wso2/oxygen-ui-icons-react';
import { type FormEvent, useState } from 'react';
import { api, type Result, type Status, useApi } from '../api';
import { Accent, IconTile, Page } from '../ui';

const TOP_K = [5, 10, 20, 50];

/** Search as the signed-in principal, so it shows exactly what that identity may see, guardrails applied. */
export default function SearchPage() {
  const caps = useApi<{ search: { modes: string[] } }>('/capabilities');
  const status = useApi<Status>('/admin/status');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('auto');
  const [spaces, setSpaces] = useState<string[]>([]);
  const [topK, setTopK] = useState(10);
  const [results, setResults] = useState<Result[] | null>(null);
  const [asked, setAsked] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim() || loading) return;
    setError('');
    setLoading(true);
    try {
      const body = { query, mode: mode === 'auto' ? undefined : mode, top_k: topK, spaces: spaces.length ? spaces : undefined };
      setResults((await api<{ results: Result[] }>('/search', 'POST', body)).results);
      setAsked(query.trim());
    } catch (err) {
      setError((err as Error).message);
      setResults(null);
    } finally {
      setLoading(false);
    }
  };
  const spaceNames = new Map((status.data?.spaces ?? []).map((s) => [s.space_id, s.name || s.space_id]));

  return (
    <Page title="Try Search" icon={<Search size={22} />}
      description="Run a query as the signed-in principal, with its permissions and guardrails applied.">
      <Card variant="outlined">
        <CardContent>
          <Form.Section>
            <Box component="form" onSubmit={search} aria-label="Search">
              <Grid container spacing={2} sx={{ alignItems: 'flex-start' }}>
                <Grid size={12}>
                  <TextField id="query" label="Query" labelPlacement="top" fullWidth autoFocus value={query}
                    placeholder="e.g. how do I roll back a deployment?" onChange={(e) => setQuery(e.target.value)}
                    helperText="Press Enter to search." />
                </Grid>
                <Grid size={{ xs: 12, md: 5 }}>
                  <TextField label="Spaces" labelPlacement="top" select fullWidth value={spaces}
                    helperText="Leave empty to search every space this principal can read."
                    slotProps={{ select: { multiple: true, displayEmpty: true,
                      renderValue: (v) => ((v as string[]).length ? (v as string[]).map((id) => spaceNames.get(id) ?? id).join(', ')
                        : 'All readable spaces') } }}
                    onChange={(e) => setSpaces(e.target.value as unknown as string[])}>
                    {(status.data?.spaces ?? []).map((s) => (
                      <MenuItem key={s.space_id} value={s.space_id}>
                        <Checkbox size="small" checked={spaces.includes(s.space_id)} />
                        <ListItemText primary={s.name || s.space_id} secondary={s.name ? s.space_id : undefined} />
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField label="Mode" labelPlacement="top" select fullWidth value={mode}
                    helperText="How matches are found." onChange={(e) => setMode(e.target.value)}>
                    <MenuItem value="auto">Best available</MenuItem>
                    {(caps.data?.search.modes ?? []).map((m) => <MenuItem key={m} value={m}>{m}</MenuItem>)}
                  </TextField>
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <TextField label="Number of results" labelPlacement="top" select fullWidth value={topK}
                    helperText="The most results returned." onChange={(e) => setTopK(Number(e.target.value))}>
                    {TOP_K.map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
                  </TextField>
                </Grid>
              </Grid>
              <Stack direction="row" sx={{ justifyContent: 'flex-start', mt: 2 }}>
                <Button type="submit" variant="contained" disabled={!query.trim() || loading}
                  startIcon={loading ? <CircularProgress size={16} color="inherit" /> : <Search size={16} />}>
                  {loading ? 'Searching…' : 'Search'}
                </Button>
              </Stack>
            </Box>
          </Form.Section>
        </CardContent>
      </Card>

      {error && <Alert severity="error">{error}</Alert>}
      {loading && (
        <Stack spacing={1.25} aria-busy="true">
          {[0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={96} />)}
        </Stack>
      )}
      {!loading && results?.length === 0 && (
        <ListingTable.Container>
          <ListingTable.EmptyState illustration={<Accent><Search size={64} /></Accent>}
            title="Nothing this principal may read matches"
            description="Try other words, choose other spaces, or sign in with a token that carries more groups." />
        </ListingTable.Container>
      )}
      {!loading && !!results?.length && (
        <Stack spacing={1.25} component="section" aria-label="Search results">
          <Typography variant="h6" component="h2" sx={{ fontWeight: 600 }}>
            {results.length} {results.length === 1 ? 'result' : 'results'} for “{asked}”
          </Typography>
          {results.map((r, n) => (
            <Card key={r.chunk_id} variant="outlined">
              <CardContent>
                <Stack direction="row" spacing={2}>
                  <IconTile><Typography variant="subtitle2" color="inherit">{n + 1}</Typography></IconTile>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5, mb: 0.5 }}>
                      <Typography variant="subtitle1" component="h3" fontWeight={600}>
                        {r.metadata.title ?? r.document_id}
                      </Typography>
                      <Chip size="small" variant="outlined" label={`Space: ${spaceNames.get(r.space_id) ?? r.space_id}`} />
                      <Chip size="small" variant="outlined" label={`Score ${r.score.toFixed(2)}`} />
                      {r.flags.map((f) => (
                        <Chip key={f} size="small" color="warning" label={`Flagged: ${f.replaceAll('_', ' ')}`} />
                      ))}
                    </Stack>
                    <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', mb: 1 }}>
                      {r.content}
                    </Typography>
                    <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
                        {r.document_id}
                      </Typography>
                      {r.metadata.source_url && (
                        <Link href={r.metadata.source_url} variant="caption" target="_blank" rel="noreferrer"
                          sx={{ wordBreak: 'break-all' }}>
                          {r.metadata.source_url}
                        </Link>
                      )}
                    </Stack>
                  </Box>
                </Stack>
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}
    </Page>
  );
}
