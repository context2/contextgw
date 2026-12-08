import React from 'react';

// The paths match static/img/logo.svg.
export default function Logo({ x, y, size }) {
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="4 4 24 24" fill="none" strokeWidth="3.4" strokeLinecap="round" aria-hidden="true">
      <path d="M19.147 8.212A8.4 8.4 0 1 0 19.147 23.788" stroke="var(--cx-ink)" />
      <path d="M23.123 11.549A8.4 8.4 0 0 1 23.123 20.451" stroke="var(--ifm-color-primary)" />
    </svg>
  );
}
