// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The CXT2 mark: a ring of context leaning forward, one coloured arc set apart and the core it carries to the agent.
function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden={true}
      style={{ flexShrink: 0, display: 'block' }}>
      <path d="M10.420 4.566A7.6 7.6 0 1 0 17.648 17.085" fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" />
      <path d="M15.091 5.057A7.6 7.6 0 0 1 19.558 12.794" fill="none" stroke="var(--logo-accent, #00fabe)" strokeWidth={3.2}
        strokeLinecap="round" />
      <circle cx="12" cy="12" r="1.8" fill="var(--logo-accent, #00fabe)" />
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
