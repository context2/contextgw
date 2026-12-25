// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A page's headline figures as separate tiles: a label with its hint and a small icon on top, the figure under it.
// The figure keeps the text colour; only the icon tile takes a tint. A tile that counts something opens it.
import { Box, Card, CardActionArea, Tooltip, Typography } from '@wso2/oxygen-ui';
import type { ReactNode } from 'react';
import { AlertCircle, Database, FileText, Info, KeyRound, Lightning, RefreshCw } from '../icons';
import { RailIcon } from './RailIcon';

interface SummaryItem {
  label: string; info: string; value: ReactNode; extra?: ReactNode; badge?: ReactNode; onClick?: () => void; icon?: ReactNode; caption?: ReactNode;
  warn?: boolean;
}

// An icon for a figure from its label, so every page gets one without naming it
function iconFor(label: string): ReactNode {
  const l = label.toLowerCase();
  if (/look|finding|warn|fail|denied|error|held/.test(l)) return <AlertCircle size={18} />;
  if (/storage|mb|size/.test(l)) return <Database size={18} />;
  if (/load|request|call|search|event/.test(l)) return <RefreshCw size={18} />;
  if (/token|key/.test(l)) return <KeyRound size={18} />;
  if (/skill|version/.test(l)) return <Lightning size={18} />;
  if (/document|file|chunk/.test(l)) return <FileText size={18} />;
  if (/memor/.test(l)) return <RailIcon name="memories" size={18} />;
  if (/user|people|member|owner/.test(l)) return <RailIcon name="users" size={18} />;
  if (/agent/.test(l)) return <RailIcon name="agents" size={18} />;
  if (/space/.test(l)) return <RailIcon name="spaces" size={18} />;
  if (/guardrail|check|rule|on\b/.test(l)) return <RailIcon name="guardrails" size={18} />;
  return <RailIcon name="overview" size={18} />;
}

function Tile({ item }: { item: SummaryItem }) {
  const warn = item.warn ?? (/look|finding|denied|failed|held/i.test(item.label) && typeof item.value === 'number' && item.value > 0);
  const inner = (
    <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 1.5, height: '100%', boxSizing: 'border-box' }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.75, fontSize: '0.8125rem', color: 'text.secondary', lineHeight: '20px' }}>
          <span>{item.label}</span>
          <Tooltip title={item.info} arrow placement="top">
            <Box component="span" tabIndex={0} role="img" aria-label={item.info} sx={{ display: 'inline-flex', color: 'text.secondary', borderRadius: '50%',
              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}><Info size={14} /></Box>
          </Tooltip>
          {item.badge}
        </Box>
        <Box aria-hidden="true" sx={{ width: 32, height: 32, flexShrink: 0, borderRadius: '10px', display: 'grid', placeItems: 'center',
          color: warn ? 'warning.main' : 'primary.main',
          bgcolor: warn ? 'rgb(var(--oxygen-palette-warning-mainChannel) / 0.12)' : 'rgb(var(--oxygen-palette-primary-mainChannel) / 0.1)' }}>
          {item.icon ?? iconFor(item.label)}
        </Box>
      </Box>
      <Box>
        <Typography component="div" className="kpi-value" sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 1, fontSize: '1.875rem', fontWeight: 600,
          lineHeight: 1.15, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', color: 'text.primary',
          '& .stat-of': { fontSize: '0.875rem', fontWeight: 400, letterSpacing: 0, color: 'text.secondary' } }}>
          {item.value}{item.extra}
        </Typography>
        {item.caption && <Typography sx={{ mt: 0.5, fontSize: '0.75rem', color: 'text.secondary' }}>{item.caption}</Typography>}
      </Box>
    </Box>
  );
  return (
    <Card variant="outlined" sx={{
      borderRadius: 'var(--radius-card)', bgcolor: 'var(--surface-card)', transition: 'transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease',
      ...(item.onClick ? { '&:hover, &:focus-within': { transform: 'translateY(-2px)', borderColor: 'rgb(var(--oxygen-palette-primary-mainChannel) / 0.5)', boxShadow: '0 8px 20px rgb(0 0 0 / 7%)' } } : {}),
      '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:hover, &:focus-within': { transform: 'none' } },
    }}>
      {item.onClick
        ? <CardActionArea onClick={item.onClick} aria-label={`Open ${item.label}`} sx={{ height: '100%', borderRadius: '16px' }}>{inner}</CardActionArea>
        : inner}
    </Card>
  );
}

/** The one summary every page uses: figures as tiles, four across on a desktop and two on a phone. */
export function SummaryCard({ items, title = 'Summary', aside }: { items: SummaryItem[]; title?: string; aside?: ReactNode; min?: number; columns?: number }) {
  return (
    <Box component="section" aria-label={title} className="kpi">
      {aside && <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>{aside}</Box>}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(auto-fit, minmax(200px, 1fr))' } }}>
        {items.map((item) => <Tile key={item.label} item={item} />)}
      </Box>
    </Box>
  );
}
