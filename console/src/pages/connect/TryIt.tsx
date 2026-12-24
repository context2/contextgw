// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Text } from '@mantine/core';
import { CopyButton } from '../../ui';

const SKILL_PROMPTS = ['List my skills.', 'Use the skill pdf-forms to fill this form.'];
const SPACE_PROMPT = 'Search my spaces for onboarding.';

// Prompts to paste into the connected agent; skills come first when the person came from Skills
export function TryIt({ skills, first }: { skills: boolean; first: boolean }) {
  const prompts = !skills ? [SPACE_PROMPT] : first ? [...SKILL_PROMPTS, SPACE_PROMPT] : [SKILL_PROMPTS[0], SPACE_PROMPT, SKILL_PROMPTS[1]];
  return (
    <section className="panel-block" aria-labelledby="try-title">
      <h3 id="try-title">Try it</h3>
      <Text size="sm" c="dimmed" mb={8}>Paste one into your agent.{skills ? ' Skills load through this same connection.' : ''}</Text>
      <ul className="prompt-list">
        {prompts.map((p) => (
          <li key={p}><span>{p}</span><CopyButton value={p} label={`Copy prompt: ${p}`} /></li>
        ))}
      </ul>
    </section>
  );
}
