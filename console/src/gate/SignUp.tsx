// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The sign-up screen's own touches: first and last name side by side, and the password rule under the password.
import type { Hints } from './FlowRenderer';

export const signUpHints = (product: string): Hints => ({
  subline: `for ${product}`,
  pairs: [['given_name', 'family_name']],
  descriptions: { password: '8+ characters' },
  labels: { given_name: 'First name', family_name: 'Last name', email: 'Work email' },
});
