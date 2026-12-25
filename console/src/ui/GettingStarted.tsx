// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Check, FileText, Globe, KeyRound, Lightning, Search, Upload } from '../icons';
import { useGo } from '../ui';
import { HeroSlider, type Slide } from './HeroSlider';
import { RailIcon } from './RailIcon';

const art = (name: string) => <RailIcon name={name} size={40} />;

// The Overview's slider: the first steps, one slide each; it reads nothing from the gateway, so it is there at once
export function GettingStarted() {
  const go = useGo();
  const slides: Slide[] = [
    { id: 'space', title: 'Bring in your knowledge', text: 'Create a space for the documents agents search.', art: art('spaces'),
      chips: [<><FileText size={14} />handbook.pdf</>, <><Check size={14} />Indexed</>, <><Globe size={14} />engineering</>],
      action: { label: 'Create space', onClick: () => go('spaces', 'new') }, link: { label: 'See all spaces', onClick: () => go('spaces') } },
    { id: 'document', title: 'Upload your first files', text: 'Agents can only search what you give them.', art: <Upload size={40} />,
      chips: [<><FileText size={14} />runbook.md</>, <><FileText size={14} />faq.docx</>, <><Upload size={14} />3 files</>],
      action: { label: 'Upload files', onClick: () => go('spaces') } },
    { id: 'agent', title: 'Connect your first agent', text: 'One address for your spaces and skills.', art: art('connect'),
      chips: [<><KeyRound size={14} />cx_live_4f2a</>, <><Globe size={14} />/mcp</>, <><Check size={14} />Connected</>],
      action: { label: 'Connect an agent', onClick: () => go('connect') } },
    { id: 'skill', title: 'Publish your first skill', text: 'Agents load it over MCP.', art: art('skills'),
      chips: [<><FileText size={14} />SKILL.md</>, <><Lightning size={14} />v1</>, <><Check size={14} />Passed</>],
      action: { label: 'Write a skill', onClick: () => go('skills', 'new') } },
    { id: 'ask', title: 'Try a search', text: 'See what your agents will find and quote.', art: art('search'),
      chips: [<><Search size={14} />roll back a deploy</>, <><FileText size={14} />3 passages</>, <><Check size={14} />Cited</>],
      action: { label: 'Open playground', onClick: () => go('search') } },
  ];
  return <HeroSlider name="Get started" slides={slides} />;
}
