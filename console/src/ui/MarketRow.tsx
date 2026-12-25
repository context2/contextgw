// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// One plugin in the catalogue, as a tile: its logo and state on top, the name and what it does, its buttons at the foot.
import { Box, Card, Link, Typography } from '@wso2/oxygen-ui';
import type { ReactNode } from 'react';
import { Badge } from './kit';

export function PluginTile(props: {
  icon: ReactNode; title: string; id?: string; badge?: string; description?: string; status: ReactNode; note?: ReactNode;
  actions?: ReactNode; onOpen?: () => void;
}) {
  return (
    <Card variant="outlined" component="article" aria-label={props.title} sx={{
      display: 'flex', flexDirection: 'column', gap: 1.5, p: 2.5, minWidth: 0, borderRadius: '16px', height: '100%', boxSizing: 'border-box',
      transition: 'border-color 160ms ease', '&:hover, &:focus-within': { borderColor: 'rgb(var(--oxygen-palette-primary-mainChannel) / 0.5)' },
    }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1.5 }}>
        <Box sx={{ display: 'grid', placeItems: 'center', width: 44, height: 44, flex: 'none' }}>{props.icon}</Box>
        <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 24 }}>{props.status}</Box>
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 8px' }}>
          <Typography component="h3" sx={{ fontSize: '1rem', fontWeight: 500, lineHeight: 1.4, m: 0 }}>
            {props.onOpen
              ? <Link component="button" type="button" underline="hover" color="inherit" onClick={props.onOpen} sx={{ font: 'inherit', textAlign: 'left' }}>{props.title}</Link>
              : props.title}
          </Typography>
          {props.badge && <Badge color="gray">{props.badge}</Badge>}
        </Box>
        {props.id && <Typography component="div" sx={{ mt: 0.25, fontSize: '0.75rem', color: 'text.secondary', fontFamily: 'var(--mono)', overflowWrap: 'anywhere' }}>{props.id}</Typography>}
        {props.description && (
          <Typography component="p" sx={{ mt: 1, mb: 0, fontSize: '0.8125rem', lineHeight: 1.5, color: 'text.secondary', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {props.description}
          </Typography>
        )}
        {props.note && <Box sx={{ mt: 1 }}>{props.note}</Box>}
      </Box>
      {props.actions && <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, pt: 0.5 }}>{props.actions}</Box>}
    </Card>
  );
}

// A module's name in a table cell: its icon, the title, and its id and version under it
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
