// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Box, Typography } from '@wso2/oxygen-ui';
import { Badge, Select } from '../../ui/kit';
import { UserPicker } from '../../ui/UserPicker';
import type { Persona, PlaygroundInfo } from './types';

const ME = '__me__';
// The fields' own labels stay for screen readers; the row's "Run as" names them for the eye
const QUIET_LABELS = { '& .MuiFormLabel-root, & label.MuiInputLabel-root': { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } };

// Who the playground runs as: yourself, or any agent with working tokens, optionally for one of its users; one row
export function RunAs({ info, value, onChange }: { info?: PlaygroundInfo; value: Persona; onChange: (p: Persona) => void }) {
  const agent = info?.agents.find((a) => a.agent === value.agent);
  return (
    <Box component="section" aria-label="Run as" sx={{
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, minHeight: 56, px: 2, py: 1, boxSizing: 'border-box',
      border: 1, borderColor: 'divider', borderRadius: '12px', bgcolor: 'background.paper', ...QUIET_LABELS,
    }}>
      <Typography component="span" sx={{ fontSize: '0.875rem', fontWeight: 500, color: 'text.secondary' }}>Run as</Typography>
      <Box sx={{ width: { xs: '100%', sm: 220 } }}>
        <Select label="Agent" size="dense" value={value.agent || ME}
          data={[{ value: ME, label: 'Me, as signed in' }, ...(info?.agents ?? []).map((a) => ({ value: a.agent, label: a.agent }))]}
          onChange={(v) => { onChange({ agent: !v || v === ME ? '' : v, user: v === ME ? '' : value.user }); }} />
      </Box>
      {value.agent && (
        <>
          <Typography component="span" sx={{ fontSize: '0.875rem', color: 'text.secondary' }}>for</Typography>
          <Box sx={{ width: { xs: '100%', sm: 220 } }}>
            <UserPicker label="Acting for" description="" value={value.user} onChange={(user) => onChange({ ...value, user })} />
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75, ml: { md: 'auto' } }}>
            <Typography component="span" sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>Reads as</Typography>
            {(agent?.groups.length ? agent.groups : ['no groups']).map((g) => <Badge key={g} color="gray">{g}</Badge>)}
          </Box>
        </>
      )}
    </Box>
  );
}
