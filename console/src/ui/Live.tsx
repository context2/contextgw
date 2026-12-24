// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Starts the console's live updates once a person is signed in; nothing is drawn.
import { useEffect } from 'react';
import { startLive } from '../live';

export function LiveStart() {
  useEffect(() => startLive(), []);
  return null;
}
