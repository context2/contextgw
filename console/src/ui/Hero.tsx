// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Button, Group } from '@mantine/core';
import type { ReactNode } from 'react';
import { ArrowRight } from '../icons';

export interface HeroTile { id: string; label: string; icon: ReactNode; onClick: () => void }

// A wide card that starts a task: a label, a title, one sentence, a button and a link, with starting points beside them
export function Hero({ label = 'Get started', title, text, action, link, sideLabel, tiles }: {
  label?: string; title: string; text: string; action: { label: string; onClick: () => void };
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
        <span className="hero-label hero-muted">{sideLabel}</span>
        <div className="hero-tiles">
          {tiles.map((t) => (
            <button key={t.id} type="button" className="hero-tile" onClick={t.onClick}>
              <span className="hero-tile-icon" aria-hidden="true">{t.icon}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
