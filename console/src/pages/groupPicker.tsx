// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { MultiSelect, TagsInput } from '@mantine/core';
import type { ReactNode } from 'react';
import { session, useApi } from '../api';

// Groups to suggest while typing: those spaces grant and people hold, or only your own when you are not an admin
export function useGroupChoices(): string[] {
  const known = useApi<{ groups?: string[] }>('/admin/console/connect');
  return known.data?.groups ?? [];
}

type Props = {
  label: string; value: string[]; onChange: (v: string[]) => void; data: string[]; description?: string; placeholder?: string;
  error?: ReactNode; inputWrapperOrder?: ('label' | 'input' | 'description' | 'error')[];
};

// A customer picks from the groups its organization made; anyone else may also type a name
export function GroupsInput(props: Props) {
  const { onChange, ...rest } = props;
  if (session.saas()) {
    return <MultiSelect {...rest} searchable placeholder={props.value.length ? undefined : 'Pick groups'}
      nothingFoundMessage="No groups yet. Create one under Groups." onChange={onChange} />;
  }
  return <TagsInput {...rest} onChange={(v) => onChange(v.map((g) => g.trim()).filter(Boolean))} />;
}
