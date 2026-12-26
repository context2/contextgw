// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A whole-page message before or outside the console, on Kumo's Empty: illustration, title, one sentence, what to do next.
import { Empty } from '@cloudflare/kumo';
import type { ReactNode } from 'react';
import { Art, type ArtName } from './Art';
import { Logo } from './Logo';
import { ThemeToggle } from './Shell';

interface Props {
  art?: ArtName;
  /** Your own mark in place of an illustration, such as an avatar. */
  mark?: ReactNode;
  title: string;
  text?: string;
  /** A command to copy, shown in Kumo's command block. */
  command?: string;
  /** The one thing to do, then a quieter second choice. */
  actions?: ReactNode;
  /** A form between the text and the actions. */
  children?: ReactNode;
  end?: ReactNode;
  wide?: boolean;
  /** Without the top bar, for a screen shown inside another page. */
  bare?: boolean;
}

export function Screen({ art, mark, title, text, command, actions, children, end, wide, bare }: Props) {
  const body = (
    <div className={`screen-card ${wide ? 'screen-card-wide' : ''}`}>
      <Empty size="base" icon={<span className="screen-art-wrap">{mark ?? (art && <Art name={art} />)}</span>} title={title} description={text} commandLine={command}
        contents={(children || actions) ? (
          <div className="screen-contents">
            {children}
            {actions && <div className="screen-actions">{actions}</div>}
          </div>
        ) : undefined} />
    </div>
  );
  if (bare) return body;
  return (
    <div className="screen-page">
      <header className="screen-top"><Logo size={24} /><span className="screen-end"><ThemeToggle />{end}</span></header>
      <main className="screen-main">{body}</main>
    </div>
  );
}

