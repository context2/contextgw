// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Anchor, Button, Group } from '@mantine/core';
import type { ReactNode } from 'react';
import { ArrowRight, CircleCheck, X } from '../icons';

export interface HeroTile { id: string; label: string; icon: ReactNode; onClick: () => void; done?: boolean }

// A wide card that starts a task: a label, a title, one sentence, a button and a link, with starting points beside them
export function Hero({ label = 'Get started', title, text, action, link, sideLabel, tiles, count, onDismiss }: {
  label?: string; count?: string; onDismiss?: () => void; title: string; text: string; action: { label: string; onClick: () => void };
  link?: { label: string; onClick: () => void }; sideLabel: string; tiles: HeroTile[];
}) {
  return (
    <section className="hero hero-wide" aria-label={title}>
      <div className="hero-main">
        <span className="hero-label">{label}</span>
        <h2>{title}</h2>
        <p>{text}</p>
        <Group gap={16}>
          <Button onClick={action.onClick}>{action.label}</Button>
          {link && (
            <Anchor component="button" type="button" size="sm" onClick={link.onClick} className="hero-link">
              {link.label}<ArrowRight size={14} />
            </Anchor>
          )}
        </Group>
      </div>
      <div className="hero-side">
        <span className="hero-label hero-muted">{sideLabel}{count && <span aria-live="polite">{`, ${count}`}</span>}</span>
        <div className="hero-tiles">
          {tiles.map((t) => (
            <button key={t.id} type="button" className="hero-tile" onClick={t.onClick}>
              <span className="hero-tile-icon" aria-hidden="true">{t.icon}</span>
              <span className="hero-tile-label">{t.label}{t.done && <span className="sr-only">, done</span>}</span>
              {t.done && <CircleCheck size={16} className="tone-success hero-tile-done" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </div>
      {onDismiss && (
        <ActionIcon className="hero-close" variant="subtle" size="sm" aria-label="Hide for now" onClick={onDismiss}><X size={14} /></ActionIcon>
      )}
    </section>
  );
}
