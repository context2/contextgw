// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { SimpleGrid, Text, Textarea } from '@mantine/core';
import { Markdown } from './Markdown';

export const TEMPLATE = (name: string) => `---
name: ${name || 'my-skill'}
description: Use when a task needs this skill.
---
# My skill

Say what the agent should do, step by step.
`;

// What follows the front matter is the skill's instructions
export const bodyOf = (text: string) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');

// Keeps the header's name in step with the name field
export const withName = (text: string, name: string) => text.replace(/^(---\r?\n[\s\S]*?)^name:.*$/m, `$1name: ${name}`);

// SKILL.md as text, with the page it makes beside it
export function Editor({ value, onChange, error }: { value: string; onChange: (text: string) => void; error?: string }) {
  return (
    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
      <Textarea label="SKILL.md" autosize minRows={16} maxRows={28} value={value} error={error} spellCheck={false}
        onChange={(e) => onChange(e.currentTarget.value)} styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', fontSize: 12 } }} />
      <div>
        <Text size="sm" fw={500} mb={4}>Preview</Text>
        <Markdown source={bodyOf(value)} />
      </div>
    </SimpleGrid>
  );
}
