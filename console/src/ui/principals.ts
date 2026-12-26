// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Who access names: a signed-in person shows as user:, never agent:, and a customer picks only what it made.
import { useEffect, useState } from 'react';
import { api, session } from '../api';

interface OrgUser { subject: string; email: string | null; name: string | null }
export const NO_CHOICES: Choices = { tenant: true, groups: [], users: [], agents: [], people: [] };
export interface Choices { tenant: boolean; groups: string[]; users: OrgUser[]; agents: string[]; people: string[] }

let loaded: Promise<Choices | null> | null = null;
// One read per page load, shared by every picker; a change to groups or a page that edits them asks again
export const loadChoices = (fresh = false): Promise<Choices | null> => {
  if (fresh || !loaded) loaded = session.can('access:view') ? api<Choices>('/admin/console/groups/choices').catch(() => null) : Promise.resolve(null);
  return loaded;
};

// Undefined while loading, null when this person may not see them
export function useChoices(fresh = false): Choices | null | undefined {
  const [found, setFound] = useState<Choices | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    void loadChoices(fresh).then((c) => { if (current) setFound(c); });
    return () => { current = false; };
  }, [fresh]);
  return found;
}

export const plainName = (who: string | null | undefined) => (who ?? '').replace(/^(agent|user):/, '');
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// A name that reads as an email belongs to a signed-in person, even where it appears as an agent
export const looksLikeEmail = (name: string) => EMAIL.test(name);
const isPerson = (name: string, people: Set<string>) => people.has(name) || looksLikeEmail(name);

// As shown: a person's agent: entry becomes their user: entry, once
export function shownGrants(grants: string[], people: Set<string>): string[] {
  return [...new Set(grants.map((g) => (g.startsWith('agent:') && isPerson(g.slice(6), people) ? `user:${g.slice(6)}` : g)))];
}

// As saved: a person also gets the agent: entry their own sessions are checked against
export function storedGrants(grants: string[], people: Set<string>): string[] {
  return [...new Set(grants.flatMap((g) => (g.startsWith('user:') && isPerson(g.slice(5), people) ? [g, `agent:${g.slice(5)}`] : [g])))];
}
