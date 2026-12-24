// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Check } from '../../icons';

export const STEPS = ['Create a key', 'Choose a client', 'Connect'];

// Numbered circles for the three steps; a step already passed can be opened again
export function Stepper({ step, skipped, onGo }: { step: number; skipped: number; onGo: (n: number) => void }) {
  return (
    <nav aria-label="Steps">
      <ol className="stepper">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const off = n === skipped;
          const done = !off && n < step;
          const body = (
            <>
              <span className="step-dot" aria-hidden="true">{done ? <Check size={14} /> : off ? '-' : n}</span>
              <span className="step-name">
                <small>{off ? 'Skipped' : `Step ${n} of 3`}</small>
                <b>{label}</b>
              </span>
            </>
          );
          return (
            <li key={label} data-state={n === step ? 'now' : off ? 'skip' : done ? 'done' : 'next'} aria-current={n === step ? 'step' : undefined}>
              {n < step ? <button type="button" className="step-item" onClick={() => onGo(n)}>{body}</button> : <div className="step-item">{body}</div>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
