// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The sign-in screen's own touches: who it signs in to, and the forgot-password link set right under the password.
import type { Hints } from './FlowRenderer';

export const signInHints = (product: string): Hints => ({
  subline: `to ${product}`,
  right: ['rich_text_forgot_password'],
  labels: { username: 'Email or username' },
});
