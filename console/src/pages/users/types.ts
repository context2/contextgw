// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
export type Status = 'active' | 'pending' | 'disabled';
export interface Person {
  id: string; email: string | null; name: string | null; sub: string; role: Role | null; status: Status; roles: string[];
  created_at: number | null; last_login_at: number | null; override: boolean; sessions: number; you: boolean;
}
export type Role = 'owner' | 'admin' | 'developer' | 'member';
export const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', admin: 'Admin', developer: 'Developer', member: 'Member' };
export interface RoleInfo { role: Role; about: string; assignable: boolean }
export type Action = 'approve' | 'disable' | 'enable' | 'set_role' | 'sign_out';

export const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
export const who = (p: Person) => p.name ?? p.email ?? p.sub;
export const roleLabel = (p: Person) => ROLE_LABEL[p.role ?? 'member'];
