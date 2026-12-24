// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Skeleton } from '@mantine/core';
import { type AuditRecord, type Status, session, useApi } from '../api';
import { useGo } from '../ui';
import { HeroSlider, type Slide } from './HeroSlider';
import { RailIcon } from './RailIcon';

const ASKED = ['console_playground_ask', 'console_playground_search', 'my_ask', 'search', 'ask'];
const art = (name: string) => <RailIcon name={name} size={72} />;

// The Overview's slider: one slide for each first step, opening on the first one not done; once all are done, quick starts
export function GettingStarted({ records, skills, ready }: { records?: AuditRecord[]; skills: number | null; ready: boolean }) {
  const go = useGo();
  const status = useApi<Status>('/admin/status');
  const tokens = useApi<{ tokens: unknown[] }>(session.can('tokens:manage') ? '/admin/console/tokens' : null);
  // Hold the place at the final size until every answer is in, so the slider opens on the right step and nothing jumps
  if (!status.data || !ready || (session.can('tokens:manage') && tokens.loading)) {
    return (
      <section className="hs hs-wait" aria-busy="true" aria-label="Get started">
        <div className="hs-slide">
          <div className="hs-main"><Skeleton height={12} width={90} /><Skeleton height={28} width="70%" mt={14} />
            <Skeleton height={14} width="55%" mt={12} /><Skeleton height={36} width={150} radius="xl" mt={22} /></div>
          <div className="hs-art"><Skeleton height={168} width={168} radius={36} /></div>
        </div>
      </section>
    );
  }
  const spaces = status.data.spaces;
  const me = session.claims().sub;
  const withDocs = spaces.find((x) => x.document_count > 0) ?? spaces[0];
  const agents = tokens.data?.tokens.length ?? 0;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const steps: (Slide & { done: boolean })[] = [
    { id: 'space', title: 'Create a space for your agents', text: 'Spaces hold the documents your agents search.', art: art('spaces'),
      done: spaces.length > 0, action: { label: 'Create space', onClick: () => go('spaces', 'new') },
      link: spaces.length ? { label: plural(spaces.length, 'space', 'spaces'), onClick: () => go('spaces') } : undefined },
    { id: 'document', title: 'Add a document', text: 'Upload files so agents have something to read.', art: art('graph'),
      done: spaces.some((x) => x.document_count > 0), action: { label: 'Upload files', onClick: () => go('spaces', withDocs?.space_id ?? 'new') } },
    { id: 'agent', title: 'Connect an agent', text: 'Give an agent a token and one address.', art: art('connect'),
      done: agents > 0, action: { label: 'Connect an agent', onClick: () => go('connect') },
      link: agents ? { label: plural(agents, 'agent', 'agents'), onClick: () => go('agents') } : undefined },
    { id: 'ask', title: 'Ask a question', text: 'Try the Playground to see answers with sources.', art: art('search'),
      done: !!records?.some((r) => r.agent === me && ASKED.includes(r.op)), action: { label: 'Open Playground', onClick: () => go('search') } },
    ...(skills !== null ? [{ id: 'skill', title: 'Add a skill', text: 'Skills are instructions your agents can load.', art: art('skills'),
      done: skills > 0, action: { label: 'New skill', onClick: () => go('skills', 'new') },
      link: skills ? { label: plural(skills, 'skill', 'skills'), onClick: () => go('skills') } : undefined }] : []),
  ];
  if (steps.every((x) => x.done)) {
    const starts: Slide[] = [
      { id: 'spaces', title: 'Your spaces', text: 'See and change what your agents can search.', art: art('spaces'), action: { label: 'Open spaces', onClick: () => go('spaces') } },
      ...(skills !== null ? [{ id: 'skills', title: 'Your skills', text: 'Write, check and share instructions for agents.', art: art('skills'),
        action: { label: 'Open skills', onClick: () => go('skills') } }] : []),
      { id: 'search', title: 'Ask the Playground', text: 'Test what your agents will find and quote.', art: art('search'), action: { label: 'Open Playground', onClick: () => go('search') } },
    ];
    return <HeroSlider label="You are all set" name="Quick starts" slides={starts} />;
  }
  const first = steps.findIndex((x) => !x.done);
  const slides = steps.map((x, i) => ({ ...x, status: x.done ? 'done' as const : i === first ? 'next' as const : undefined }));
  return <HeroSlider name="Get started" slides={slides} start={first} />;
}
