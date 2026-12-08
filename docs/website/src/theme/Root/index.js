import React from 'react';
import Beam from '@site/src/components/Beam';

export default function Root({ children }) {
  return (
    <>
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
        <defs><Beam id="cx-beam" x={220} y={220} seconds={4} /></defs>
      </svg>
      {children}
    </>
  );
}
