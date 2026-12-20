// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The loading mark: the classic | / - \ spinner. One size and one place everywhere, in the middle of whatever is loading.
import { useEffect, useState } from 'react';

const FRAMES = '|/-\\';

// Every spinner on screen shows the same frame at the same moment, whenever it appeared
const frameAt = (step: number) => Math.floor(performance.now() / step) % FRAMES.length;

export function Loading({ compact = false }: { compact?: boolean }) {  // compact: inside a card or a table, so no tall area around it
  const [frame, setFrame] = useState(() => frameAt(100));
  useEffect(() => {
    const step = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 400 : 100;  // slower, never frozen
    const timer = window.setInterval(() => { if (!document.hidden) setFrame(frameAt(step)); }, step);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="loading" data-compact={compact || undefined} role="status" aria-label="Loading">
      <span className="spinner" aria-hidden="true">{FRAMES[frame]}</span>
    </div>
  );
}
