// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Box, Typography } from '@wso2/oxygen-ui';
import type { ReactNode } from 'react';

// A plugin's or module's name in a table cell: its icon, the title, and its id under it
export function ModuleName({ icon, title, id, note }: { icon: ReactNode; title: string; id?: string; note?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, minWidth: 0, py: 0.5 }}>
      <Box aria-hidden="true" sx={{ display: 'grid', placeItems: 'center', width: 36, height: 36, flex: 'none' }}>{icon}</Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography component="div" sx={{ fontSize: '0.875rem', fontWeight: 500 }}>{title}</Typography>
        {id && <Typography component="div" sx={{ fontSize: '0.75rem', color: 'text.secondary', fontFamily: 'var(--mono)' }}>{id}</Typography>}
        {note}
      </Box>
    </Box>
  );
}
