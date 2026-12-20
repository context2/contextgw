// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
const PLAIN = /^[A-Za-z_][A-Za-z0-9_./-]*( [A-Za-z0-9_./-]+)*$/;
const RESERVED = /^(true|false|null|yes|no|on|off|~)$/i;

const scalar = (value: unknown): string => {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return '[]';
  if (typeof value === 'object') return '{}';
  if (typeof value === 'string') return PLAIN.test(value) && !RESERVED.test(value) ? value : JSON.stringify(value);
  return String(value);
};
const nested = (value: unknown): value is object => typeof value === 'object' && value !== null && Object.keys(value).length > 0;

function lines(value: object, pad: string): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (!nested(item)) return [`${pad}- ${scalar(item)}`];
      const inner = lines(item, `${pad}  `);
      inner[0] = `${pad}- ${inner[0].slice(pad.length + 2)}`;
      return inner;
    });
  }
  return Object.entries(value).flatMap(([key, item]) => (nested(item)
    ? [`${pad}${scalar(key)}:`, ...lines(item, `${pad}  `)]
    : [`${pad}${scalar(key)}: ${scalar(item)}`]));
}

export const toYaml = (value: unknown) => (nested(value) ? lines(value, '').join('\n') : scalar(value));
