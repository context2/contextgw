// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Card, Form, Input, Typography } from '@arco-design/web-react';
import { useState } from 'react';
import { api, session } from '../api';
import { Logo, useTitle } from '../ui';

export default function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useTitle('Sign in');

  const submit = async () => {
    if (!token.trim() || busy) return;
    setError('');
    setBusy(true);
    session.signIn(token.trim());
    try {
      await api('/admin/status');
      onSignedIn();
    } catch (err) {
      session.signOut();
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="cx-signin">
      <div className="cx-signin-brand">
        <Logo size={32} color="#fff" />
        <h2>Permission-aware context for your agents</h2>
        <p>Serve cited, access-controlled context over MCP, REST or A2A, directly or behind any AI gateway.</p>
      </div>
      <div className="cx-signin-form">
        <Card bordered style={{ width: '100%', maxWidth: 480 }} bodyStyle={{ padding: 32 }}>
          <Form layout="vertical" onSubmit={() => { void submit(); }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 24 }}>
              <Logo size={28} />
              <div>
                <Typography.Title heading={5} style={{ margin: 0 }}>Sign in to CXT2</Typography.Title>
                <Typography.Text type="secondary">The context gateway console</Typography.Text>
              </div>
            </div>
            {error && <Alert type="error" role="alert" content={error} style={{ marginBottom: 24 }} />}
            <Form.Item label="Admin token" required validateStatus={error ? 'error' : undefined}
              extra="A bearer token with an admin grant. To make one locally, run cx token console-admin --group cx-admins">
              <Input.TextArea autoSize={{ minRows: 4 }} autoFocus disabled={busy} aria-label="Admin token" aria-required="true"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.closest('form')?.requestSubmit(); }
                }}
                placeholder="e.g. eyJhbGciOiJSUzI1NiIs..." value={token} onChange={setToken} />
            </Form.Item>
            <Button htmlType="submit" type="primary" disabled={!token.trim()} loading={busy}>
              {busy ? 'Signing in...' : 'Sign in'}
            </Button>
          </Form>
        </Card>
      </div>
    </div>
  );
}
