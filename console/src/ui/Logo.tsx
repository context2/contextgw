// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The CXT2 mark: a ring of context with one lime arc set apart, the piece that passes through to the agent.
export function Mark({ size = 20, title }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}
      aria-label={title} style={{ flexShrink: 0, display: 'block' }}>
      <path d="M14.847 4.953A7.6 7.6 0 1 0 14.847 19.047" fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" />
      <path d="M18.445 7.973A7.6 7.6 0 0 1 18.445 16.027" fill="none" stroke="var(--logo-accent, #a3e635)" strokeWidth={3.2}
        strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ size = 20, wordmark = true }: { size?: number; wordmark?: boolean }) {
  return (
    <span className="logo" style={{ fontSize: size * 0.8 }}>
      <Mark size={size} />
      {wordmark && <span className="logo-word">CXT2</span>}
    </span>
  );
}
