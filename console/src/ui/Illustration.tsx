// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

export function Illustration({ children }: { children: ReactNode }) {
  return (
    <div className="cx-illus" aria-hidden="true">
      <svg viewBox="0 0 120 120">
        <circle className="cx-illus-ring" cx="60" cy="60" r="57" />
        <circle className="cx-illus-disc" cx="60" cy="60" r="40" />
        <circle className="cx-illus-dot" cx="18" cy="38" r="3" />
        <circle className="cx-illus-dot" cx="104" cy="82" r="4" />
        <circle className="cx-illus-dot" cx="92" cy="20" r="2.5" />
      </svg>
      <span className="cx-illus-icon">{children}</span>
    </div>
  );
}
