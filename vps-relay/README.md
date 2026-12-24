# Streamerz Kick relay

See [Accounts and Kick](ACC.md) to choose between the existing Worker and a VPS.

For a VPS, prefer [streamerz-relay](https://github.com/PedroZamecki/streamerz-relay): the same relay in
Rust, with the same routes and data folder. It is a single binary using about 5 MB of RAM, has a
one-command installer for free servers, and includes a stress test.

Kick sends follows, subscriptions, gifts and the rest as signed webhooks, which need a public HTTPS
address. This relay is that address: it checks each webhook, keeps it for a day and passes it to your
desktop over a WebSocket. The desktop checks Kick's signature again, so the relay can't make events up.

Node 22 or newer, no dependencies, a few tens of MB of RAM. Any small VPS is enough.

## Set it up (5 minutes)

1. Point a domain (for example `relay.example.com`) at your server and open ports 80 and 443.
2. In your Kick app (kick.com, Settings, Developer), turn webhooks on with the URL
   `https://relay.example.com/api/v1/kick/events`.
3. Copy this folder to the server and write the settings:

   ```sh
   cp .env.example .env
   openssl rand -hex 32    # for RELAY_SHARED_SECRET
   nano .env               # Kick client ID and secret, shared secret, RELAY_DOMAIN
   ```

4. Start it, with HTTPS included:

   ```sh
   docker compose --profile https up -d --build
   ```

5. Check it: `curl https://relay.example.com/healthz`, then

   ```sh
   curl -X POST -H "Authorization: Bearer $SECRET" https://relay.example.com/api/v1/relay/test
   ```

Already have a reverse proxy? Leave out `--profile https` and proxy to `127.0.0.1:8787`, WebSockets
included.

### Without Docker

```sh
sudo install -d /opt/streamerz-kick-relay
sudo install -m 644 server.mjs store.mjs kick.mjs ws.mjs package.json /opt/streamerz-kick-relay/
sudo install -m 600 .env /etc/streamerz-kick-relay.env
sudo install -m 644 streamerz-kick-relay.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now streamerz-kick-relay
```

The unit runs `/usr/bin/node`; change `ExecStart` if yours is elsewhere. Then install Caddy and use
`Caddyfile.example` as `/etc/caddy/Caddyfile` with your domain.

## Routes

| Route | Who | What |
| --- | --- | --- |
| `POST /api/v1/kick/events` | Kick | Signed webhooks |
| `GET /api/v1/desktop/kick/events/<broadcaster id>?after=<id>&events=<list>` | Desktop, WebSocket | The listed events |
| `GET /api/v1/desktop/kick/follows/<broadcaster id>?after=<id>` | Desktop, WebSocket | Follows only |
| `GET /healthz` | Anyone | Mode, uptime, connections |
| `GET /api/v1/relay/status` | Desktop | Subscriptions, queued events, last webhook, signing key |
| `POST /api/v1/relay/test` | Desktop | Checks the Kick app, the signing key and the subscription API |

Events: `channel.followed`, `livestream.status.updated`, `livestream.metadata.updated`,
`channel.subscription.new`, `channel.subscription.renewal`, `channel.subscription.gifts`,
`moderation.banned`, `kicks.gifted` and `chat.message.sent`. Without `events` you get all of them but
chat. A connection asks Kick for the subscriptions it needs.

Each WebSocket message is one event:

```json
{"id": "<message id>", "time": "<time>", "signature": "<base64>", "eventType": "channel.followed",
 "eventVersion": "1", "body": "<Kick's JSON, byte for byte>"}
```

Check `signature` with Kick's public key over `id + "." + time + "." + body`. Kick does not sign the
event type, so treat `eventType` as a label and check that the body matches it. `?after=<id>` sends
what arrived after that message; an unknown id sends everything kept.

## Who may listen

- `AUTH_MODE=shared_secret` (your own server): `Authorization: Bearer <RELAY_SHARED_SECRET>` or
  `X-Relay-Secret`. Whoever has the secret can listen to any channel your app subscribes to.
- `AUTH_MODE=streamerz` (a service for Streamerz accounts): the desktop's token in `Authorization`,
  checked against `STREAMERZ_VERIFY_URL` (the account must have the required feature), and its Kick
  token in `Kick-Authorization`, checked with Kick so only the channel's owner listens. Both headers
  are needed on every desktop route. Tokens are never stored or logged. Connections close with
  `Renew` every 15 minutes, so the session is checked again.

Browsers are refused: a request with an `Origin` header gets 403.

## What is kept

Events stay 24 hours, at most 5,000 per broadcaster (chat goes first), in `DATA_DIR`, so a restart
loses nothing. Only channels a desktop has asked for are kept. Ten minutes after the last desktop
leaves, the subscriptions this relay created are removed (`IDLE_UNSUBSCRIBE_MS`, 0 to keep them).

A Kick app has one webhook URL: once it points here, another relay using the same app gets nothing.

## Tests

```sh
node --test test.mjs
```
