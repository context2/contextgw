// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useGo } from '../ui';
import { HeroSlider, type Slide } from './HeroSlider';
import { RailIcon } from './RailIcon';

const art = (name: string) => <RailIcon name={name} size={72} />;

// The Overview's slider: the first steps, one slide each; it reads nothing from the gateway, so it is there at once
export function GettingStarted() {
  const go = useGo();
  const slides: Slide[] = [
    { id: 'space', title: 'Bring in your knowledge', text: 'Create a space for the documents agents search.', art: art('spaces'),
      action: { label: 'Create space', onClick: () => go('spaces', 'new') } },
    { id: 'document', title: 'Upload your first files', text: 'Agents can only search what you give them.', art: art('graph'),
      action: { label: 'Upload files', onClick: () => go('spaces') } },
    { id: 'agent', title: 'Connect your first agent', text: 'One token and one address, in minutes.', art: art('connect'),
      action: { label: 'Connect an agent', onClick: () => go('connect') } },
    { id: 'skill', title: 'Publish your first skill', text: 'Reusable instructions every agent can load.', art: art('skills'),
      action: { label: 'Write a skill', onClick: () => go('skills', 'new') } },
    { id: 'ask', title: 'Try a search', text: 'See what your agents will find and quote.', art: art('search'),
      action: { label: 'Open Playground', onClick: () => go('search') } },
  ];
  return <HeroSlider name="Get started" slides={slides} />;
}
