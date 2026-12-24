// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import type { IconType } from 'react-icons';
import { SiClaude, SiCursor, SiModelcontextprotocol } from 'react-icons/si';
import { TbApi, TbBrandVscode, TbKeyOff, TbTerminal2 } from 'react-icons/tb';

export const SIGN_IN = 'signin';  // the option that needs no key
export interface Client {
  id: string; name: string; text: string; icon: IconType;
  keyless: boolean;  // connects through the gateway's sign in, so no key
  suggest: string;  // the agent name offered when a key is made
  steps: string[];  // plain steps in the app, three at most
}
export interface Snippet { label: string; note: string; code: string; link?: { label: string; href: string } }
export interface App { id: string; name: string; steps: string[] }

const ASKED = 'Sign in when asked';
// Apps that connect through sign in, with what a person does in each
export const APPS: App[] = [
  { id: 'claude', name: 'Claude', steps: ['Open Settings, Connectors', 'Add custom connector, paste the address', ASKED] },
  { id: 'cursor', name: 'Cursor', steps: ['Open Settings, MCP', 'Add a server, paste the address', ASKED] },
  { id: 'vscode', name: 'VS Code', steps: ['Run MCP: Add Server from the palette', 'Choose HTTP, paste the address', ASKED] },
];

export const CLIENTS: Client[] = [
  { id: 'mcp', name: 'MCP', text: 'Any app that speaks MCP', icon: SiModelcontextprotocol, keyless: false, suggest: 'mcp-agent',
    steps: ['Open the MCP settings of your app', 'Add an HTTP server with this address', 'Add the Authorization header'] },
  { id: 'claude', name: 'Claude', text: 'Web and desktop apps', icon: SiClaude, keyless: false, suggest: 'claude',
    steps: ['Open Settings, Connectors', 'Add custom connector, paste the address', 'Add the key as a header'] },
  { id: 'claude-code', name: 'Claude Code', text: 'Command line coding agent', icon: TbTerminal2, keyless: false, suggest: 'claude-code',
    steps: ['Open a terminal', 'Paste the command and press Enter', 'Run /mcp to see it listed'] },
  { id: 'cursor', name: 'Cursor', text: 'AI code editor', icon: SiCursor, keyless: false, suggest: 'cursor',
    steps: ['Choose Add to Cursor', 'Or paste the JSON into mcp.json', 'Check Settings, MCP lists it'] },
  { id: 'vscode', name: 'VS Code', text: 'Copilot agent mode', icon: TbBrandVscode, keyless: false, suggest: 'vscode',
    steps: ['Choose Add to VS Code', 'Or paste the JSON into mcp.json', 'Start the server from that file'] },
  { id: 'rest', name: 'REST API', text: 'Services, scripts and backends', icon: TbApi, keyless: false, suggest: 'rest-agent',
    steps: ['Copy the command', 'Run it in a terminal', 'Use the same header in your code'] },
  { id: SIGN_IN, name: 'Sign in without a key', text: 'Apps that ask you to sign in', icon: TbKeyOff, keyless: true, suggest: 'agent',
    steps: [] },
];
export const clientById = (id: string | null) => CLIENTS.find((c) => c.id === id);

const b64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

// Ready to paste, with the address and the key already in place
export function snippets(client: string, origin: string, token: string): Snippet[] {
  const mcp = `${origin}/mcp`;
  const headers = { Authorization: `Bearer ${token}` };
  const json = (root: string, server: object) => JSON.stringify({ [root]: { contextgw: server } }, null, 2);
  if (client === 'claude-code') {
    return [{ label: 'Command', note: 'Run this in your terminal.', code: `claude mcp add --transport http contextgw ${mcp} --header "Authorization: Bearer ${token}"` }];
  }
  if (client === 'cursor') {
    const link = `cursor://anysphere.cursor-deeplink/mcp/install?name=contextgw&config=${encodeURIComponent(b64(JSON.stringify({ url: mcp, headers })))}`;
    return [{ label: 'mcp.json', note: 'Paste into ~/.cursor/mcp.json, or the project .cursor/mcp.json.', code: json('mcpServers', { url: mcp, headers }),
      link: { label: 'Add to Cursor', href: link } }];
  }
  if (client === 'vscode') {
    const link = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: 'contextgw', type: 'http', url: mcp, headers }))}`;
    return [{ label: 'mcp.json', note: 'Paste into .vscode/mcp.json in your project.', code: json('servers', { type: 'http', url: mcp, headers }),
      link: { label: 'Add to VS Code', href: link } }];
  }
  if (client === 'claude') {
    return [{ label: 'Connector', note: 'Use this address, and send the key as a header.', code: `Address  ${mcp}\nHeader   Authorization: Bearer ${token}` }];
  }
  if (client === 'mcp') {
    return [
      { label: 'Address and header', note: 'The address, and the header that holds the key.', code: `Address  ${mcp}\nHeader   Authorization: Bearer ${token}` },
      { label: 'JSON', note: 'Or add this server to the app settings.', code: json('mcpServers', { type: 'http', url: mcp, headers }) },
    ];
  }
  return [
    { label: 'curl', note: 'Search from any service or script.', code: `curl -s ${origin}/cx/v1/search \\\n  -H "Authorization: Bearer ${token}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"query": "how do I roll back a deployment?", "top_k": 5}'` },
    { label: 'Base address', note: 'Every call starts from this address.', code: `${origin}/cx/v1` },
  ];
}

// What a key can do, by the names the permission presets carry
export const PRESETS: { id: string; label: string; text: string; scopes: string[] }[] = [
  { id: 'read', label: 'Read only', text: 'Search and read what its groups share.', scopes: ['cx:search', 'cx:read'] },
  { id: 'write', label: 'Read and write', text: 'Also add documents and keep memories.', scopes: ['cx:search', 'cx:read', 'cx:write'] },
  { id: 'build', label: 'Builder', text: 'Also create spaces and connect sources.', scopes: ['cx:search', 'cx:read', 'cx:write', 'cx:spaces'] },
  { id: 'all', label: 'Everything', text: 'Every permission, short of being an admin.', scopes: ['cx:*'] },
];
export const presetFor = (scopes: string[]) => PRESETS.find((p) => p.scopes.length === scopes.length && p.scopes.every((s) => scopes.includes(s)));
