// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Box, Button, Card, CardContent, CircularProgress, Stack, TextField, Typography } from '@wso2/oxygen-ui';
import { type FormEvent, useState } from 'react';
import { api, session } from '../api';
import { Logo, useTitle } from '../ui';

/** The console uses the admin API, so it signs in with a bearer token carrying an admin grant. */
export default function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle('Sign in');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim() || busy) return;
    setError('');
    setBusy(true);
    session.signIn(token.trim());
    try {
      await api('/admin/status'); // proves the token is valid and carries an admin grant
      onSignedIn();
    } catch (err) {
      session.signOut();
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', bgcolor: 'background.default', p: 2 }}>
      <Card variant="outlined" component="form" onSubmit={submit} noValidate sx={{ width: '100%', maxWidth: 480 }}>
        <CardContent sx={{ p: 4 }}>
          <Stack spacing={3}>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
              <Logo size={28} />
              <Box>
                <Typography variant="h5" fontWeight={600}>Sign in to CX</Typography>
                <Typography variant="body2" color="text.secondary">The context gateway console</Typography>
              </Box>
            </Stack>
            {error && <Alert severity="error" role="alert">{error}</Alert>}
            <TextField label="Admin token" labelPlacement="top" fullWidth multiline minRows={4} autoFocus required
              disabled={busy} error={!!error}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.closest('form')?.requestSubmit(); }
              }}
              placeholder="e.g. eyJhbGciOiJSUzI1NiIs..." value={token} onChange={(e) => setToken(e.target.value)}
              helperText="A bearer token with an admin grant. To make one locally, run cx token console-admin --group cx-admins" />
            <Box>
              <Button type="submit" variant="contained" disabled={!token.trim() || busy}
                startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>
                {busy ? 'Signing in...' : 'Sign in'}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
