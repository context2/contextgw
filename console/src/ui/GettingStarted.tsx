// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useGo } from '../ui';
import { HeroSlider, type Slide } from './HeroSlider';
import { RailIcon } from './RailIcon';

const art = (name: string) => <RailIcon name={name} size={72} />;

// The Overview's slider: the first steps, one slide each; it reads nothing from the gateway, so it is there at once
export function GettingStarted() {
  const go = useGo();
  const slides: Slide[] = [
    { id: 'space', title: 'Create a space for your agents', text: 'Spaces hold the documents your agents search.', art: art('spaces'),
      action: { label: 'Create space', onClick: () => go('spaces', 'new') }, link: { label: 'Your spaces', onClick: () => go('spaces') } },
    { id: 'document', title: 'Add a document', text: 'Upload files so agents have something to read.', art: art('graph'),
      action: { label: 'Open spaces', onClick: () => go('spaces') } },
    { id: 'agent', title: 'Connect an agent', text: 'Give an agent a token and one address.', art: art('connect'),
      action: { label: 'Connect an agent', onClick: () => go('connect') }, link: { label: 'Your agents', onClick: () => go('agents') } },
    { id: 'skill', title: 'Add a skill', text: 'Skills are instructions your agents can load.', art: art('skills'),
      action: { label: 'New skill', onClick: () => go('skills', 'new') }, link: { label: 'Your skills', onClick: () => go('skills') } },
    { id: 'ask', title: 'Ask a question', text: 'Try the Playground to see answers with sources.', art: art('search'),
      action: { label: 'Open Playground', onClick: () => go('search') } },
  ];
  return <HeroSlider name="Get started" slides={slides} />;
}
