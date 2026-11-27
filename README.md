# Streamerz web

Public desktop guides and a private account pilot for Streamerz. The public site runs without a database, a domain or a provider registration. The pilot adds email or Google sign-in and a reversible request for cloud backups. The [90-day delivery plan](PLAN.md) covers managed Kick, creator grants and the conditions for starting paid sales.

## Run locally

Use Node 22.23.4 or newer on a supported Node release. From this directory:

```sh
npm ci
npm run dev
```

Open the local URL printed by Wrangler. This builds the static site and starts the Worker locally. Restart the command after editing a page. For live editing of public pages alone, run `npx astro dev`. Wrangler serves both the pages and API for a complete test.

| Request | Access | Result |
| --- | --- | --- |
| GET /healthz | Public | Process readiness and pilot configuration sanity. Dependency availability is checked when used. |
| GET /api/pilot | Public | Enrollment state and support contact. When open, also the Supabase origin and browser publishable key. |
| GET /api/backup-interest | Signed-in user | Current user's saved request as an interested boolean. |
| PUT /api/backup-interest | Signed-in user | Record the request once. Repeating the request has the same result. |
| DELETE /api/backup-interest | Signed-in user | Withdraw the request. Safe to retry. |

## Prepare a private staging environment

1. Use accounts owned by the maintainer. Choose the staging HTTPS origin, record the renewal price before purchasing a domain, set MFA and save recovery codes offline. A Cloudflare staging hostname is enough for initial web tests.
2. In a dedicated Supabase project, run [001_backup_interest.sql](supabase/migrations/001_backup_interest.sql) once in the SQL editor. Keep the `private` schema outside the exposed Data API schemas. Public RPCs run with the caller's rights. The row is keyed by the authenticated user and is deleted with that account.
3. In Supabase Auth, disable new user sign-ups and anonymous sign-ins. Provision the invited test addresses through the admin dashboard. Keep email sign-in enabled. Configure a transactional SMTP sender and set the email login template to include the numeric `{{ .Token }}` value. Test a real inbox and a non-invited address.
4. Configure **Google sign-in for identity** in Supabase. Register the exact callback Supabase gives you with Google. Set the Auth site URL and allow the exact staging return URL ending in `/pilot/`. Use separate exact URLs in production. Use basic identity scopes. The YouTube Data API connection is a separate registration and consent decision.
5. For local testing, copy `.dev.vars.example` to `.dev.vars`. Set `PILOT_CONTACT` to a monitored private mailbox, `SUPABASE_URL` to the project HTTPS origin and `SUPABASE_PUBLISHABLE_KEY` to the project's `sb_publishable_` key. Set `PILOT_ENABLED=true` only after configuring Auth and the migration. For a deployed environment set the same names in Worker bindings. The browser receives the publishable key. Store admin credentials and Google client secrets only in their respective provider consoles.
6. Build and check the deployment locally with `npm run build` and `npx wrangler deploy --dry-run`. To publish an authorized staging deployment, select the maintainer's Cloudflare account and the intended Worker name before deploying. Default configuration serves public pages with enrollment closed. Keep the privacy contact configured whenever accounts exist.
7. With two invited identities, complete email and Google sign-in, request a backup, reload, withdraw, and sign out. Confirm that each sees only its own state, an uninvited Google identity cannot enter, and the same verified email reaches the intended account on both methods. Check account recovery before enrolling anyone else.

The SDK stores the session in this browser. The Worker forwards the user's bearer token to a fixed Supabase RPC using a publishable key. The database derives ownership from that token. Static downloads, images and guides load independently of account-service availability.

## Operate the pilot

Count requests in the Supabase SQL editor with `select count(*) from private.backup_interest;`. Count active rows. Withdrawal and account deletion remove the row. No email export is needed.

Use the private contact for account deletion. Verify the requester's identity, delete the matching Auth user through the dashboard, and check that the request row disappeared. Keep the support record free of tokens and chat history. Review actual hosting log retention, the published operator contact and provider settings before admitting real users.

To pause invitations, stop provisioning users and keep normal access available for existing testers. To close the web pilot, set `PILOT_ENABLED=false`. This closes the portal and Worker routes. To suspend access at Supabase during an incident, also revoke the authenticated role's EXECUTE privileges on the two RPCs and manage affected sessions there. For a site regression, restore the last verified Worker and asset deployment. Preserve the database when rolling back the website.

## Verification

```sh
npm test
npx playwright install chromium
npm run test:browser
npm run build
npx wrangler deploy --dry-run
```

After Chromium is available, `npm run verify` runs the service tests, browser checks and deployment dry run in order. Set `CHROMIUM_PATH` to use installed Chromium. Browser tests run the real local Worker and built static assets. The account journey uses browser fixtures for identity and preference responses. Worker tests exercise the RPC mapping. The migration test runs PostgreSQL through PGlite with simulated Supabase auth roles and two separate user identities. The hosted Auth gateway, email delivery, provider consent and production DNS require the staging checks above.

The optional stdio adapter lives in [mcp](mcp/). Install its dependencies with `npm ci --prefix mcp` and test it with `npm --prefix mcp test`. Its health tool can call the running Worker using `STREAMERZ_WEB_URL`. The older connection-status tool targets a proposed managed OAuth endpoint and has fixture coverage only. The website build and its test suite run independently of this adapter.

## Desktop content

The logo, screenshots and automation reference come from desktop release [v1.10.1](https://github.com/PedroZamecki/streamerz/releases/tag/v1.10.1), commit `1490e0c7e621fd6863a503638fd7ca6e87f7d41b`. The screenshots are optimized local WebP copies. The full automation guide and its plain Markdown download are built from the same file. When updating the desktop reference, update the pin in `src/lib/release.js`, copy `docs/AUTOMATION.md` from that tag and verify the guide steps and screenshots against the release. Third-party and desktop asset notices are in [public/licenses](public/licenses/).
