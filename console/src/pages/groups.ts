// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useApi } from '../api';

// Groups to suggest while typing: those spaces grant and people hold, or only your own when you are not an admin
export function useGroupChoices(): string[] {
  const known = useApi<{ groups?: string[] }>('/admin/console/connect');
  return known.data?.groups ?? [];
}
