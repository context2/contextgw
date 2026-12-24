// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { CodeBlock } from '../../ui';

// The whole key in plain sight, with Copy at its edge
export function KeyBlock({ token, onCopied }: { token: string; onCopied: () => void }) {
  return (
    <div className="key-block">
      <span className="key-label" id="key-label">Key</span>
      <CodeBlock code={token} onCopy={onCopied} />
    </div>
  );
}
