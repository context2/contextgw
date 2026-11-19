// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
  Divider, IconButton, LinearProgress, ListingTable, Skeleton, Stack, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import { Bot, Trash } from '@wso2/oxygen-ui-icons-react';
import { useState } from 'react';
import { api, useApi, useLive } from '../api';
import { Accent, IconTile, Page, relativeTime, useNotice } from '../ui';

interface Memory { memory_id: string; content: string; importance: number; last_updated: string | null }
interface Agent {
  agent: string;
  usage: { tokens_per_day: number | null; tokens_remaining?: number; resets_at?: number };
  owners: { user: string | null; memories: Memory[] }[];
}
interface Agents { agents: Agent[]; memory_scope: 'agent' | 'user'; memory_ttl_days: number }
type Forget = { memory_id?: string; agent?: string; user?: string | null; label: string };

export default function AgentsPage() {
  const view = useApi<Agents>('/admin/console/agents');
  useLive(view.refresh);
  const { notify, element } = useNotice();
  const [confirm, setConfirm] = useState<Forget | null>(null);

  const forget = async (f: Forget) => {
    setConfirm(null);
    const { label: _, ...body } = f;
    await notify(api('/admin/console/memories/forget', 'POST', body), 'Forgotten');
    view.refresh();
  };
  const data = view.data;

  return (
    <Page title="Agents" icon={<Bot size={22} />}
      description="Every agent seen calling this gateway, how much of its daily token quota is left, and what it remembers for each user.">
      {view.error && <Alert severity="error">{view.error}</Alert>}
      {!data && !view.error && <Skeleton variant="rounded" height={320} />}
      {data && (
        <Typography variant="body2" color="text.secondary">
          Memories belong to {data.memory_scope === 'user' ? 'the user, shared by all of their agents' : 'one agent acting for one user'}
          {data.memory_ttl_days ? `, and are forgotten after ${data.memory_ttl_days} days untouched` : ', and are kept until forgotten'}.
          Change this on the Runtime page.
        </Typography>
      )}
      {data?.agents.length === 0 && (
        <ListingTable.Container>
          <ListingTable.EmptyState illustration={<Accent><Bot size={64} /></Accent>} title="No agents yet"
            description="Agents appear here once they call the gateway or remember something." />
        </ListingTable.Container>
      )}
      {data?.agents.map((a) => {
        const count = a.owners.reduce((n, o) => n + o.memories.length, 0);
        const quota = a.usage.tokens_per_day;
        const used = quota ? quota - (a.usage.tokens_remaining ?? quota) : 0;
        return (
          <Card key={a.agent} variant="outlined">
            <CardContent>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'center' } }}>
                <IconTile><Bot size={20} /></IconTile>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="subtitle1" fontWeight={600} sx={{ fontFamily: 'monospace' }}>{a.agent}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {count} {count === 1 ? 'memory' : 'memories'} for {a.owners.length} {a.owners.length === 1 ? 'user' : 'users'}
                  </Typography>
                </Box>
                <Box sx={{ minWidth: 220 }}>
                  {quota ? (
                    <>
                      <Typography variant="caption" color="text.secondary">
                        {used.toLocaleString()} of {quota.toLocaleString()} tokens today
                        {a.usage.resets_at ? `, resets ${new Date(a.usage.resets_at * 1000).toLocaleTimeString()}` : ''}
                      </Typography>
                      <LinearProgress variant="determinate" value={Math.min(100, (used / quota) * 100)} />
                    </>
                  ) : <Chip size="small" variant="outlined" label="No daily token quota" />}
                </Box>
                {count > 0 && (
                  <Button size="small" variant="outlined" color="error" startIcon={<Trash size={14} />}
                    onClick={() => setConfirm({ agent: a.agent, label: `every memory ${a.agent} holds` })}>
                    Forget All
                  </Button>
                )}
              </Stack>
              {a.owners.map((o) => (
                <Box key={o.user ?? '-'} sx={{ mt: 2 }}>
                  <Divider />
                  <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 1.5, mb: 0.5 }}>
                    <Typography variant="subtitle2">{o.user ? `For ${o.user}` : 'Acting alone'}</Typography>
                    <Button size="small" color="error"
                      onClick={() => setConfirm({ agent: a.agent, user: o.user, label: `what ${a.agent} remembers for ${o.user ?? 'itself'}` })}>
                      Forget these
                    </Button>
                  </Stack>
                  <Stack divider={<Divider flexItem />}>
                    {o.memories.map((m) => (
                      <Stack key={m.memory_id} direction="row" spacing={2} sx={{ py: 1, alignItems: 'flex-start' }}>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{m.content}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            {relativeTime(m.last_updated)} · importance {m.importance.toFixed(2)}
                          </Typography>
                        </Box>
                        <Tooltip title="Forget this memory">
                          <IconButton size="small" aria-label="Forget this memory" onClick={() => forget({ memory_id: m.memory_id, label: '' })}>
                            <Trash size={16} />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    ))}
                  </Stack>
                </Box>
              ))}
            </CardContent>
          </Card>
        );
      })}

      <Dialog open={!!confirm} onClose={() => setConfirm(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Forget memories?</DialogTitle>
        <DialogContent>
          <DialogContentText>This permanently forgets {confirm?.label}. The agent cannot recall them again.</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={() => setConfirm(null)}>Cancel</Button>
          <Button variant="contained" color="error" onClick={() => confirm && forget(confirm)}>Forget</Button>
        </DialogActions>
      </Dialog>
      {element}
    </Page>
  );
}
