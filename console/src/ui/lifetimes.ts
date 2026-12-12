// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0

// How long a new token lasts, in hours as the gateway takes them; 0 never expires
export const LIFETIMES = [
  { value: '24', label: '1 day' }, { value: '168', label: '1 week' }, { value: '720', label: '1 month' },
  { value: '2160', label: '3 months' }, { value: '4320', label: '6 months' }, { value: '8760', label: '12 months' },
  { value: '0', label: 'Never expires' },
];
export const DEFAULT_LIFETIME = '168';  // a week: a leaked token ages out, and Renew keeps the ones in use going
export const EXPIRING_SOON_HOURS = 72;  // the Tokens page warns about a token this close to its end
export const MAX_HOURS = 8760;  // the longest the gateway issues for, a year; a longer ask is refused

// A token issued to never expire still carries an expiry, a century out
export const neverExpires = (t: { issued_at: number; expires_at: number | null }) =>
  t.expires_at !== null && t.expires_at - t.issued_at > 50 * 365 * 86_400;
