// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The Get started hero: one step at a time on a tint of the accent; text and actions on the left, a small picture of
// the step on the right; arrows, dots, swipe and the arrow keys move between steps. It never closes and never moves alone.
import { Box, Button, IconButton, Link, Typography } from '@wso2/oxygen-ui';
import { type KeyboardEvent, type ReactNode, type TouchEvent, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from '../icons';

export interface Slide {
  id: string; title: string; text: string; action: { label: string; onClick: () => void }; link?: { label: string; onClick: () => void };
  art: ReactNode; chips?: ReactNode[]; status?: 'done' | 'next';
}

const accent = (a: number) => `rgb(var(--oxygen-palette-primary-mainChannel) / ${a})`;
const SPOTS = [{ left: 0, top: 10 }, { right: 0, top: 34 }, { left: 26, bottom: 4 }];

function Picture({ s }: { s: Slide }) {
  return (
    <Box aria-hidden="true" sx={{ position: 'relative', width: 280, height: 140, flexShrink: 0, display: { xs: 'none', md: 'block' } }}>
      <Box sx={{
        position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: 92, height: 92, borderRadius: '24px',
        display: 'grid', placeItems: 'center', color: 'primary.main', border: '1px solid', borderColor: accent(0.25),
        background: `linear-gradient(135deg, ${accent(0.22)}, ${accent(0.06)})`, boxShadow: `0 12px 32px ${accent(0.18)}`,
      }}>{s.art}</Box>
      {(s.chips ?? []).map((chip, i) => (
        <Box key={i} sx={{
          position: 'absolute', ...SPOTS[i % 3],
          display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.25, height: 30, borderRadius: '10px', fontSize: '0.75rem', fontWeight: 500,
          color: 'text.primary', bgcolor: 'var(--surface-card-raised)', border: '1px solid', borderColor: 'var(--surface-card-border)', boxShadow: '0 4px 12px rgb(0 0 0 / 8%)',
          whiteSpace: 'nowrap', fontFamily: 'var(--mono)', '& svg': { color: 'primary.main' },
        }}>{chip}</Box>
      ))}
    </Box>
  );
}

export function HeroSlider({ name, slides }: { name: string; slides: Slide[] }) {
  const [at, setAt] = useState(0);
  const touch = useRef(0);
  const go = (n: number) => setAt(Math.max(0, Math.min(slides.length - 1, n)));
  const key = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === 'ArrowLeft') go(at - 1);
  };
  const end = (e: TouchEvent) => {
    const moved = e.changedTouches[0].clientX - touch.current;
    if (Math.abs(moved) > 48) go(at + (moved < 0 ? 1 : -1));
  };
  const controls = (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
      <IconButton size="small" aria-label="Previous step" disabled={at === 0} onClick={() => go(at - 1)} sx={{ width: 36, height: 36 }}><ChevronLeft size={16} /></IconButton>
      {slides.map((s, i) => (
        <Box key={s.id} component="button" type="button" aria-label={`Step ${i + 1} of ${slides.length}`} aria-current={i === at || undefined} onClick={() => go(i)}
          sx={{ width: 24, height: 24, p: 0, border: 0, background: 'none', cursor: 'pointer', display: 'grid', placeItems: 'center', borderRadius: '50%',
            '&::before': { content: '""', width: i === at ? 20 : 7, height: 7, borderRadius: 4, transition: 'width 200ms ease', bgcolor: i === at ? 'primary.main' : 'text.disabled' },
            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' }, '@media (prefers-reduced-motion: reduce)': { '&::before': { transition: 'none' } } }} />
      ))}
      <IconButton size="small" aria-label="Next step" disabled={at === slides.length - 1} onClick={() => go(at + 1)} sx={{ width: 36, height: 36 }}><ChevronRight size={16} /></IconButton>
    </Box>
  );
  return (
    // The arrow keys and swipes are shortcuts; the arrows and dots do the same with a click
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <Box component="section" className="hero" aria-roledescription="carousel" aria-label={name} onKeyDown={key}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }} onTouchEnd={end}
      sx={{
        position: 'relative', overflow: 'hidden', borderRadius: 'var(--radius-card)', border: '1px solid', borderColor: accent(0.22),
        background: `radial-gradient(${accent(0.06)} 1px, transparent 1px) 0 0 / 16px 16px, var(--surface-accent)`,
      }}>
      <Box sx={{ display: 'flex', transition: 'transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1)', transform: `translateX(-${at * 100}%)`,
        '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}>
        {slides.map((s, i) => (
          <Box key={s.id} role="group" aria-roledescription="slide" aria-label={`Step ${i + 1} of ${slides.length}`} aria-hidden={i !== at || undefined} inert={i !== at}
            sx={{ flex: '0 0 100%', minWidth: 0, display: 'flex', alignItems: 'center', gap: 4, px: { xs: 2.5, sm: 4 }, py: { xs: 2.5, sm: 3 }, minHeight: { md: 200 }, boxSizing: 'border-box' }}>
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Typography variant="overline" sx={{ color: 'primary.main', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.08em', lineHeight: 1.5 }}>
                Get started
              </Typography>
              <Typography variant="h2" component="h2" sx={{ fontSize: { xs: '1.375rem', sm: '1.75rem' }, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.25 }}>{s.title}</Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.875rem', maxWidth: 480 }}>{s.text}</Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 2, rowGap: 1.5, pt: 1.5 }}>
                <Button variant="contained" onClick={s.action.onClick}>{s.action.label}</Button>
                {s.link && (
                  <Link component="button" type="button" variant="body2" underline="hover" onClick={s.link.onClick}
                    sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontWeight: 500 }}>{s.link.label}<ArrowRight size={16} /></Link>
                )}
                <Box sx={{ ml: { xs: 0, sm: 'auto' }, flexBasis: { xs: '100%', sm: 'auto' } }}>{controls}</Box>
              </Box>
            </Box>
            <Picture s={s} />
          </Box>
        ))}
      </Box>
    </Box>
  );
}
