// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The CXT2 mark: agent and user as two circles, and the lens where they meet, the only context that passes.
function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden={true}
      style={{ flexShrink: 0, display: 'block' }}>
      <circle cx="8.677" cy="12.0" r="8.308" fill="#0044f4" />
      <circle cx="15.323" cy="12.0" r="8.308" fill="#00fabe" />
      <path d="M12.0 4.386A8.308 8.308 0 0 1 12.0 19.614A8.308 8.308 0 0 1 12.0 4.386Z" fill="currentColor" />
    </svg>
  );
}

export function Logo({ size = 20, wordmark = true }: { size?: number; wordmark?: boolean }) {
  return (
    <span className="logo" style={{ fontSize: size * 0.8 }}>
      <Mark size={size} />
      {wordmark && <span className="logo-word">Context Gateway</span>}
    </span>
  );
}
