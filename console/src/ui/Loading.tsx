// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The page loading picture: the mark, its two circles grey and apart, drawing together and taking the gateway's colours
export function Loading({ compact = false }: { compact?: boolean }) {
  const size = compact ? 44 : 88;
  return (
    <div className="mark-loader" data-compact={compact || undefined} role="status" aria-label="Loading">
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <circle className="mark-agent" cx="8.677" cy="12" r="8.308" />
        <circle className="mark-user" cx="15.323" cy="12" r="8.308" />
        <path className="mark-lens" d="M12.0 4.386A8.308 8.308 0 0 1 12.0 19.614A8.308 8.308 0 0 1 12.0 4.386Z" />
      </svg>
    </div>
  );
}
