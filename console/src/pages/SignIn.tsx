// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Box, Button, FormLabel, Paper, Stack, TextField, Typography } from '@wso2/oxygen-ui';
import { type FormEvent, useState } from 'react';
import { api, session } from '../api';

/** The console uses the admin API, so it signs in with a bearer token carrying an admin grant. */
export default function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [token, setToken] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    session.signIn(token);
    try {
      await api('/admin/status'); // proves the token is valid and carries an admin grant
      onSignedIn();
    } catch (err) {
      session.signOut();
      setError((err as Error).message);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', bgcolor: 'background.default', p: 2 }}>
      <Paper component="form" onSubmit={submit} sx={{ p: 4, width: '100%', maxWidth: 480 }}>
        <Stack spacing={2}>
          <Typography variant="h5">Sign in to the console</Typography>
          <Typography color="text.secondary">
            Paste a bearer token with an admin grant. For local development, run{' '}
            <code>cx token console-admin --group cx-admins</code>.
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          <div>
            <FormLabel htmlFor="token">Admin token</FormLabel>
            <TextField id="token" fullWidth multiline minRows={3} placeholder="e.g. eyJhbGciOiJSUzI1NiIs..."
              value={token} onChange={(e) => setToken(e.target.value)} />
          </div>
          <Box>
            <Button type="submit" variant="contained" disabled={!token.trim()}>Sign in</Button>
          </Box>
        </Stack>
      </Paper>
    </Box>
  );
}
