// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type ReactNode } from 'react';
import { CopyButton, Section } from '../../ui';

const SKILL_PROMPTS = ['List my skills.', 'Use the skill pdf-forms to fill this form.'];
const SPACE_PROMPT = 'Search my spaces for onboarding.';

// Prompts to paste into the connected agent; skills come first when the person came from Skills
export function TryIt({ skills, first, footer }: { skills: boolean; first: boolean; footer?: ReactNode }) {
  const prompts = !skills ? [SPACE_PROMPT] : first ? [...SKILL_PROMPTS, SPACE_PROMPT] : [SKILL_PROMPTS[0], SPACE_PROMPT, SKILL_PROMPTS[1]];
  return (
    <Section title="Try it" description={skills ? 'Paste one in. Skills load here too.' : 'Paste one into your agent.'} footer={footer}>
      <ul className="prompt-list">
        {prompts.map((p) => (
          <li key={p}><span>{p}</span><CopyButton value={p} label={`Copy prompt: ${p}`} /></li>
        ))}
      </ul>
    </Section>
  );
}
