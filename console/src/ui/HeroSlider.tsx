// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Anchor, Button, Group } from '@mantine/core';
import { type KeyboardEvent, type ReactNode, type TouchEvent, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, X } from '../icons';

export interface Slide {
  id: string; title: string; text: string; action: { label: string; onClick: () => void }; link?: { label: string; onClick: () => void };
  art: ReactNode; status?: 'done' | 'next';
}

// One step at a time: a title, a sentence and a button on the left, a large picture on the right; arrows, dots, swipe and keys move on
export function HeroSlider({ label = 'Get started', name, slides, start = 0, onDismiss }: {
  label?: string; name: string; slides: Slide[]; start?: number; onDismiss?: () => void;
}) {
  const [at, setAt] = useState(Math.min(start, slides.length - 1));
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
  return (
    // The arrow keys and swipes are shortcuts; the arrows and dots do the same with a click
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section className="hs" aria-roledescription="carousel" aria-label={name} onKeyDown={key}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }} onTouchEnd={end}>
      <div className="hs-track" style={{ transform: `translateX(-${at * 100}%)` }}>
        {slides.map((s, i) => (
          <div key={s.id} className="hs-slide" role="group" aria-roledescription="slide" aria-label={`Step ${i + 1} of ${slides.length}`}
            aria-hidden={i !== at || undefined} inert={i !== at}>
            <div className="hs-main">
              <span className="hero-label">{label}</span>
              <h2>{s.title}</h2>
              <p>{s.text}</p>
              <Group gap={16}>
                <Button onClick={s.action.onClick}>{s.action.label}</Button>
                {s.link && (
                  <Anchor component="button" type="button" size="sm" onClick={s.link.onClick} className="hero-link">{s.link.label}<ArrowRight size={14} /></Anchor>
                )}
              </Group>
            </div>
            <div className="hs-art" aria-hidden="true"><span>{s.art}</span></div>
          </div>
        ))}
      </div>
      <div className="hs-controls">
        <ActionIcon variant="default" size="sm" aria-label="Previous step" disabled={at === 0} onClick={() => go(at - 1)}><ChevronLeft size={14} /></ActionIcon>
        <div className="hs-dots">
          {slides.map((s, i) => (
            <button key={s.id} type="button" className="hs-dot" aria-label={`Step ${i + 1} of ${slides.length}${s.status === 'done' ? ', done' : ''}`}
              aria-current={i === at || undefined} data-done={s.status === 'done' || undefined} onClick={() => go(i)} />
          ))}
        </div>
        <ActionIcon variant="default" size="sm" aria-label="Next step" disabled={at === slides.length - 1} onClick={() => go(at + 1)}><ChevronRight size={14} /></ActionIcon>
      </div>
      {onDismiss && <ActionIcon className="hero-close" variant="subtle" size="sm" aria-label="Hide for now" onClick={onDismiss}><X size={14} /></ActionIcon>}
    </section>
  );
}
