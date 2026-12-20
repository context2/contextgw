// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
export const LOCKED = new Set(['secrets-redaction']);  // the gateway refuses a chain without these

export const CONTENT_DESCRIPTION = 'Runs on every response, in order.';

export const LAYER_ICONS: Record<string, string> = { identity: 'pii-redaction', authorization: 'grants', request: 'shared-rate-limits' };

export const settingLabel = (key: string) => {
  const words = key.replaceAll('_', ' ').replace(/\burl\b/gi, 'URL');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
