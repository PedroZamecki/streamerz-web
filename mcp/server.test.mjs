import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

async function connect(t, fixture, session = '') {
  const http = createServer(fixture);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(() => new Promise((resolve) => http.close(resolve)));

  const client = new Client({ name: 'streamerz-web-test', version: '0.1.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('./server.mjs', import.meta.url))],
    env: {
      STREAMERZ_WEB_URL: `http://127.0.0.1:${http.address().port}`,
      STREAMERZ_WEB_SESSION: session,
    },
  });
  t.after(() => client.close());
  await client.connect(transport);
  return client;
}

test('discovers both tools and reads public health without credentials', async (t) => {
  const requests = [];
  const client = await connect(t, (request, response) => {
    requests.push([request.method, request.url, request.headers.authorization]);
    response.end(JSON.stringify({ status: 'ok' }));
  }, 'fixture-session');

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), ['web_connection_status', 'web_health']);
  assert.deepEqual((await client.callTool({ name: 'web_health' })).structuredContent, { status: 'ok' });
  assert.deepEqual(requests, [['GET', '/healthz', undefined]]);
});

test('returns only the requested account connection state', async (t) => {
  const client = await connect(t, (request, response) => {
    if (request.url !== '/v1/connections/kick' ||
        request.headers.authorization !== 'Bearer fixture-session') {
      response.writeHead(401).end();
      return;
    }
    response.end(JSON.stringify({
      provider: 'kick',
      state: 'connected',
      refresh_token: 'fixture-provider-token',
    }));
  }, 'fixture-session');

  const result = await client.callTool({ name: 'web_connection_status', arguments: { provider: 'kick' } });
  assert.deepEqual(result.structuredContent, { provider: 'kick', state: 'connected' });
  assert.doesNotMatch(JSON.stringify(result), /fixture-provider-token/);
});

test('requires a session before contacting the service', async (t) => {
  let calls = 0;
  const client = await connect(t, (_request, response) => {
    calls++;
    response.writeHead(401).end();
  });

  const result = await client.callTool({ name: 'web_connection_status', arguments: { provider: 'youtube' } });
  assert.equal(result.isError, true);
  assert.deepEqual(JSON.parse(result.content[0].text), { error: 'session_required' });
  assert.equal(calls, 0);
});

test('reports HTTP failures and rejects mismatched providers', async (t) => {
  const client = await connect(t, (request, response) => {
    if (request.url === '/healthz') {
      response.writeHead(503).end('private operational detail');
      return;
    }
    response.end(JSON.stringify({ provider: 'kick', state: 'connected' }));
  }, 'fixture-session');

  const health = await client.callTool({ name: 'web_health' });
  assert.equal(health.isError, true);
  assert.deepEqual(JSON.parse(health.content[0].text), { error: 'service_http_error', status: 503 });

  const connection = await client.callTool({
    name: 'web_connection_status', arguments: { provider: 'youtube' },
  });
  assert.equal(connection.isError, true);
  assert.deepEqual(JSON.parse(connection.content[0].text), { error: 'invalid_service_response' });
});

test('does not follow redirects when carrying a session', async (t) => {
  let redirected = false;
  const client = await connect(t, (request, response) => {
    if (request.url === '/v1/connections/kick') {
      response.writeHead(302, { Location: '/unexpected-destination' }).end();
      return;
    }
    redirected = true;
    response.end('{}');
  }, 'fixture-session');

  const result = await client.callTool({
    name: 'web_connection_status', arguments: { provider: 'kick' },
  });
  assert.equal(result.isError, true);
  assert.deepEqual(JSON.parse(result.content[0].text), { error: 'service_unreachable' });
  assert.equal(redirected, false);
});
