# Accounts and Kick at acc.streamerz.app

## Start with the existing service

1. In Cloudflare, add `acc.streamerz.app` as a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) on the existing Streamerz Worker. Keep the workers.dev address, Supabase project and Durable Object bindings. Installed desktops still use that original address for sign-in and events. A DNS redirect can lose a webhook body or WebSocket upgrade.
2. Verify TLS and account access. Keep the existing Supabase sign-in callbacks. If people will sign in on the new domain, add its exact callback URLs to the allowed redirects and test sign-in, desktop pairing, refresh and revocation on both hosts first.
3. Check the Worker's `PILOT_ENABLED`, `DESKTOP_ENABLED` and `KICK_FOLLOWS_ENABLED` flags, the `KICK_FOLLOWS` binding and the server-side secrets `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET`. Grant `kick_follows` to one test account. Keep optional chat delivery off unless needed.
4. Use a separate Kick app and isolated staging credentials first. Set its webhook to the staging equivalent of `https://acc.streamerz.app/api/v1/kick/events`. Each Kick app has one destination. Record the previous URL before switching production.
5. Sign in to Streamerz and Kick as the test broadcaster. Check one real follow, reconnect with the last message ID and check for duplicates. Verify a second account cannot subscribe to the first channel. On failed delivery, restore the previous webhook URL and check subscriptions again.

The Worker checks [Kick's signature](https://github.com/KickEngineering/KickDevDocs/blob/main/events/webhook-security.md) over the message ID, timestamp and unchanged body. It checks freshness and routes events by broadcaster. The desktop connects out over a WebSocket. Keep OBS and the local automation API private. Never log tokens or webhook bodies.

## Budget and scale

100 requests per second for ten minutes is 60,000 requests. Sustained all day it is 8,640,000. The [free Workers limit](https://developers.cloudflare.com/workers/platform/limits/) is 100,000 requests per day across the account. Count sign-ins, retries and other APIs too. Durable Objects, database usage and egress have their own limits. Serve [static content](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) directly where routing allows. Keep accounts and permissions in Supabase and route events over existing connections. Avoid polling and storing chat in the account database.

For sustained traffic, compare paid Workers with a small VPS using signed test traffic. Measure p95 acknowledgement time, duplicate delivery, memory, CPU and reconnect backlog at 100 requests per second plus bursts. Include a restart and a slow client. A Rust relay could keep the same wire format, bounded queues and replay window. Change runtimes only after measuring where time goes.

## When a VPS makes sense

- For one owner, install [streamerz-relay](https://github.com/PedroZamecki/streamerz-relay) (or the Node [relay setup](README.md)) with `RELAY_DOMAIN=relay.streamerz.app` and `AUTH_MODE=shared_secret`. Give it its own Kick app. Select Custom VPS relay in Streamerz, enter the HTTPS origin and relay secret and use Test relay. Anyone with this secret can listen to all subscribed channels.
- For multiple accounts, use `AUTH_MODE=streamerz`, `STREAMERZ_VERIFY_URL=https://streamerz.streamerz-web.workers.dev/api/v1/desktop/account` and `STREAMERZ_REQUIRED_FEATURE=kick_follows`. The relay validates account access and Kick channel ownership. Keep Caddy on public ports 80 and 443 and keep the relay port private.
- Before moving the hosted webhook, route the hosted WebSocket feed to that same relay through a trusted, fixed endpoint. The Worker can advertise `kickRelayOrigin`, but installed desktops still use the account origin. Setting `KICK_RELAY_VPS_URL` alone cannot move those connections. Never forward desktop or Kick credentials to an arbitrary advertised URL. Keep the old receiver ready during cutover.
