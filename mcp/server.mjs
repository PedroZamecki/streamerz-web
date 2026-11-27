import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const base = new URL(process.env.STREAMERZ_WEB_URL ?? 'http://127.0.0.1:8787');
const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
if (
  (base.protocol !== 'https:' && !(base.protocol === 'http:' && loopback)) ||
  base.username || base.password
) {
  throw new Error('Use an HTTPS origin or a local HTTP origin for STREAMERZ_WEB_URL.');
}

const server = new McpServer({ name: 'streamerz-web', version: '0.1.0' });
const readOnly = { annotations: { readOnlyHint: true, openWorldHint: true } };

function result(value, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value) }],
    ...(isError ? { isError: true } : { structuredContent: value }),
  };
}

async function readService(path, schema, headers = {}) {
  let response;
  try {
    response = await fetch(new URL(path, base), {
      headers: { Accept: 'application/json', ...headers },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return result({ error: 'service_unreachable' }, true);
  }
  if (!response.ok) {
    return result({ error: 'service_http_error', status: response.status }, true);
  }
  const body = await response.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return result({ error: 'invalid_service_response' }, true);
  }
  return result(parsed.data);
}

server.registerTool('web_health', {
  ...readOnly,
  description: 'Check whether the configured Streamerz web service is ready.',
}, () => readService('/healthz', z.object({ status: z.literal('ok') })));

const provider = z.enum(['kick', 'youtube']);
const connection = z.object({
  provider,
  state: z.enum(['disconnected', 'pending', 'connected', 'reconnect_required', 'disabled']),
});

server.registerTool('web_connection_status', {
  ...readOnly,
  description: 'Read the signed-in test account’s Kick or YouTube connection state.',
  inputSchema: { provider },
}, ({ provider: requestedProvider }) => {
  const session = process.env.STREAMERZ_WEB_SESSION;
  if (!session) {
    return result({ error: 'session_required' }, true);
  }
  return readService(
    `/v1/connections/${requestedProvider}`,
    connection.refine((body) => body.provider === requestedProvider),
    { Authorization: `Bearer ${session}` },
  );
});

await server.connect(new StdioServerTransport());
