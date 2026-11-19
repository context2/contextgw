// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Shared page pieces: the page frame, load and error states, notices, and card sections.
import { Alert, Card, CardContent, PageContent, PageTitle, Skeleton, Snackbar, Stack, Typography } from '@wso2/oxygen-ui';
import { type ReactNode, useState } from 'react';

export function Page(props: { title: string; subtitle: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <PageContent>
      <PageTitle>
        <PageTitle.Header>{props.title}</PageTitle.Header>
        <PageTitle.SubHeader>{props.subtitle}</PageTitle.SubHeader>
        {props.actions && <PageTitle.Actions>{props.actions}</PageTitle.Actions>}
      </PageTitle>
      <Stack spacing={3}>{props.children}</Stack>
    </PageContent>
  );
}

/** A titled card; `action` sits at the right of the title. */
export function Section(props: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h6">{props.title}</Typography>
          {props.action}
        </Stack>
        {props.children}
      </CardContent>
    </Card>
  );
}

/** Loading skeletons, or the error alone (a failed request is never shown as an empty list), or the content. */
export function Loaded<T>(props: { state: { data?: T; error?: string; loading: boolean }; children: (data: T) => ReactNode }) {
  const { data, error, loading } = props.state;
  if (error) return <Alert severity="error">Couldn't load this page: {error}</Alert>;
  if (loading && !data) return <Stack spacing={1}>{[0, 1, 2].map((i) => <Skeleton key={i} height={48} />)}</Stack>;
  return <>{data && props.children(data)}</>;
}

/** A snackbar for action results: `notify(promise, "Synced")` reports success or the error. */
export function useNotice() {
  const [notice, setNotice] = useState<{ text: string; severity: 'success' | 'error' } | null>(null);
  const notify = async <T,>(work: Promise<T>, success: string): Promise<T | undefined> => {
    try {
      const result = await work;
      setNotice({ text: success, severity: 'success' });
      return result;
    } catch (e) {
      setNotice({ text: (e as Error).message, severity: 'error' });
    }
  };
  const element = (
    <Snackbar open={!!notice} autoHideDuration={5000} onClose={() => setNotice(null)}>
      {notice ? <Alert severity={notice.severity} onClose={() => setNotice(null)}>{notice.text}</Alert> : undefined}
    </Snackbar>
  );
  return { notify, element };
}

export const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : 'Never');
