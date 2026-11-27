# Streamerz web pilot delivery plan

## What the first 90 days should prove

A new streamer can find the correct desktop download and use an overlay. An invited streamer can connect Kick without creating a developer application. A creator can give a specific person an overlay, publish a revision, and see that person use it on a second stream. These are three independently useful releases. Finish and observe one before expanding the next.

The maintainer owns the domain and provider accounts. The desktop app stays free to download and run locally. The service is optional. Budget one domain renewal and aim for zero fixed monthly hosting expense during the experiment. Expected platform revenue is at most US$15 total over three months. No checkout, seller onboarding or paid infrastructure is necessary to test the first three journeys.

## What works today

- [x] Public homepage, desktop downloads, setup and overlay guides, screenshots and a release-pinned automation guide. The automation guide also has a plain Markdown URL. Public pages work when account access is closed.
- [x] One local deployment serves static files and the web API. The account page loads the identity SDK only when enrollment is enabled.
- [x] Configurable email code and Google account access. The account pilot has one operation with a lasting effect: a user can request backups or withdraw. Each account contributes at most one vote. Deleting its Auth record removes its vote.
- [x] Tested the public journey at 375 and 1280 pixels. Tested the browser sign-in and withdrawal flow with fixtures, the Worker contract, and database isolation with two PostgreSQL identities.
- [ ] Prove hosted identity, invite restrictions, email delivery, Google consent, deletion and recovery in staging. Publish after reviewing the real operator contact and data handling. A provider registration or a passing fixture alone does not complete a release.

Setup, commands and rollback procedures are in [README.md](README.md). Use these checkboxes to record evidence as it becomes available. Keep tokens, email addresses and test-account details out of the repository.

## Delivery sequence for one part-time maintainer

Assume two two-hour work sessions per week plus a short weekly inbox review. This is a planning estimate. If a provider review takes longer, move the creator interviews and documentation work forward. Keep at most one feature awaiting tester feedback at a time.

| Target | Work and dependency | Evidence to finish |
| --- | --- | --- |
| Weeks 1 and 2 | Owner selects a domain and monitored address. Publish static pages on staging. Configure one Supabase project, exact callbacks, SMTP and invited users. Prepare the Google verification materials in parallel. | One Brazilian tester and one US tester each find the right download and complete the clock guide. Test two accounts, both login methods, withdrawal and deletion. Record which steps needed help. |
| Weeks 3 and 4 | Register the staging Kick app. Exercise the narrowest chat grant with one owned channel. Decide what happens on each side of the desktop boundary. Write the contract below before adding a desktop button. | Complete a browser callback and verified identity lookup on a real test account. Demonstrate expired or denied consent, or record which case still needs a fixture. Decide the credential handling from provider policy and actual API behavior. |
| Weeks 5 and 6 | Implement managed Kick for one broadcaster on an opt-in desktop build. Add reconnect and disconnect. Keep the existing user-provided credentials path available. | One tester connects, sends one message to their own test channel, refreshes on expiry and disconnects. Confirm the message on the receiving channel. Check offline startup and idle resources. |
| Weeks 7 and 8 | Invite three to five creators across Brazil and the US. Ask for one owned overlay, permission to distribute it in the cohort and the name of one recipient. Manually review before publishing. | A recipient can preview, install and use the overlay offline. An unrelated account cannot download it. A creator ships a second version and the recipient chooses whether to update. |
| Weeks 9 and 10 | Observe a second stream, fix installation friction and assess backup interest. If fewer than 100 accounts currently request backups, keep collecting requests. | Record repeat use, failure reasons, unique requests and weekly support minutes. At the threshold, first measure real consented or representative export sizes before promising coverage. |
| Weeks 11 to 13 | Ask creators for a price for a specific asset and ask potential buyers whether they would buy it. Work through fees, disputes and payout eligibility for the actual business. | Decide to keep free sharing, open a small domestic paid pilot, or pause. Record the evidence and owner decision. |

## Public release and operations

1. Test locally without credentials. Deploy to an owner-controlled staging hostname. Confirm HTTPS, the public download target, versioned docs, 404 handling and mobile navigation.
2. Use streamerz.app as the first choice, subject to availability and renewal price. Buy the domain through the owner's account after reviewing checkout. Add DNS, MFA and recovery access. A temporary host allows development before the purchase.
3. Configure staging and production independently. During the private phase, a single hosted test environment plus local fixtures is sufficient. Register production callback URLs and credentials separately before promoting managed integrations.
4. Accept bugs through the project tracker and private data requests through the monitored address. A weekly support block is the default. Pause new invites if two successive reviews exceed the available support time. Handle credential incidents immediately.
5. Revisit hosted spending when an actual incident affects testers, a quota approaches exhaustion, or a funded feature needs it. Record hosting, mail and storage costs separately from gross asset sales and platform commission.

Before opening the web repository publicly, the owner chooses its license. Keep the desktop notices with the copied assets. Each creator keeps ownership of their package and grants permission for the specific distribution offered. Obtain that permission before uploading a pilot asset. Keep operational credentials and user data outside the source repository.

## Accounts and desktop pairing

Supabase Auth owns identity. Its stable user ID owns grants and backup requests across login methods. Email and Google are the first two choices. Test explicit linking, an account with a different provider email, unlinking, loss of a login method and preservation of library items before adding Twitch as a third sign-in choice. An authenticated account with a different email requires proof of both identities before a merge. Streaming permissions have a separate consent screen and lifecycle.

For the desktop release:

1. The desktop creates a short-lived pairing transaction with a fresh secret challenge. Open the system browser on the service's pairing page. Show the current account and the device the user is authorizing.
2. The signed-in user approves or cancels in the browser. Only the initiating desktop, presenting proof for its challenge, can exchange the approved transaction once. Expired, repeated or cancelled transactions cannot create a session.
3. Persist a revocable device session through the desktop credential store. A device token is scoped to its account and operations. Provide a device list and individual revocation, including from another signed-in device.
4. Link state to the authenticated account on the server. Reject client-supplied account IDs as proof of ownership. A denied or interrupted setup must leave the previous working connection intact.

Start this work after hosted account sign-in passes. Keep desktop operations in its toolkit-independent core. Existing project rules already cover desktop MCP exposure. The web portal can use ordinary HTTP and browser tests.

## Managed integrations

| Integration | First production decision | Evidence |
| --- | --- | --- |
| Kick | Begin with one broadcaster, identity and chat send. Add moderation permissions when a tester enables a moderation feature. Preserve separate broadcaster and bot roles. | Record official app ownership, scopes, redirect, exchange, refresh, revoke and a real chat receipt. Test moderation only in an owned or explicitly authorized test channel. |
| YouTube | Prepare an owner-controlled Google project, verified domain, privacy notice, feature-to-scope table, quota estimate and demo. Current desktop code uses youtube.force-ssl and has an unofficial live read path. Review both with the actual product use before submitting. | Record review status and granted quota separately. Confirm one authorized write on a test channel. If review stalls, keep the current advanced desktop setup available. |
| Twitch | Keep the existing public-client desktop integration. Keep broadcaster, bot and website sign-in permissions distinct. | Exercise both desktop roles and revocation. Add website identity only after the account-linking tests pass. |
| TikTok and Spotify | Inventory each feature and its access terms. TikTok LIVE behavior and Login Kit identity are separate capabilities. Spotify development access has limits on a public rollout. | Document which official capabilities are available to Streamerz, which need approval and which use local integrations. |
| Other connectors | Audit each desktop integration by feature. OBS and Streamlabs Desktop are local connections. StreamElements and Streamlabs have existing token-based paths. | Record whether OAuth applies, app owner, scopes, approval, rate limit, off switch and test owner. Offer managed credentials only for approved paths. |

**Kick service contract.** Start, status and disconnect operate on the authenticated user's connection. The callback checks a single-use state, exact redirect and PKCE verifier before exchanging a code. Store the provider identity and scopes, the token expiry, and encrypted credentials in a server-only store. Keep the application secret and encryption key outside the database. Return only state, provider identity suitable for display and granted capabilities to the UI.

Default to a narrow server call for sending one chat message if the provider permits this use. Determine whether direct desktop access with a short-lived token is permitted and needed for other features before exposing it. Serialize refreshes per connection, persist a rotated refresh token atomically, and stop a late refresh from reviving a disconnected account. Never retry an ambiguous chat send automatically. During service outages show the managed connection as unavailable and keep local actions and overlays running. Ship behind an independent feature switch.

The current Kick path and scopes are in [desktop kick.rs](https://github.com/PedroZamecki/streamerz/blob/v1.10.1/src/kick.rs). Use the [Kick token flow](https://docs.kick.com/getting-started/generating-tokens-oauth2-flow), [Google scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) and [YouTube quota guidance](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits) when preparing the actual registrations.

## Creator pilot

The first library needs three records: an asset owned by a creator, an immutable reviewed version with a file hash, and an access grant from that creator to a recipient account. Keep packages private. A creator may grant and revoke access only for an asset they control. Deduplicate retries. On each download, verify the grant before issuing a short-lived file link. Revocation takes effect for future links; links already issued can work until their short expiry. Installed copies remain usable offline.

Use the existing desktop .streamerz package format, inspection screen and install flow. Start with reviewed overlays that use bundled media and need no external program. Uploads can contain HTML and actions. Check archive paths, expanded size and declared permissions before release. Use screenshots for web previews. If interactive previews become necessary, isolate them from account pages and credentials. Publish updates as new versions, preserve existing settings and show additional permissions before install. A revoked sharing grant and a paid license will need distinct refund and access rules later.

Recruit via existing creator relationships. A manual onboarding session is enough for the pilot. Record only the asset version, whether installation succeeded, whether the recipient used it again and the question that consumed support time. Measure demand through interviews and opt-ins.

## Backup design at 100 requests

One manual snapshot of up to 100,000 compressed bytes per account uses at most 10 MB of snapshot payload for 100 accounts. Plan separately for overhead, object versions and transfer. A stable account ID owns one current manifest. Keep its schema version, desktop version, byte count, checksum and storage object reference.

- Export only agreed portable fields. Never upload the raw settings file or Community database. Action text and user-defined parameters can contain embedded secrets. Preview the selected content, omit unsupported or credential-bearing fields and let the user remove items. Reference purchased assets through the library.
- Check compressed size and a bounded unpacked size before upload and restore. Accept an exactly full file. Store a verified replacement before atomically switching the manifest. Preserve the previous snapshot if upload fails, and clean up unreferenced objects.
- Restore into a clean test profile, show a change preview, create a local rollback copy and reconnect service accounts separately. Test version incompatibility, an interrupted restore, competing uploads, unauthorized reads and deletion.
- If ordinary configurations do not fit, present the measured size distribution and a smaller useful export or revised quota to the owner. The 100-user threshold opens the experiment. It does not guarantee a useful restore.

## Paid sales decision

Keep creator sharing free during the initial test. Before taking a commission, verify the operating entity, seller agreement, asset ownership, invoicing responsibilities, processor eligibility, supported currencies and who covers refunds or disputes. Get a Brazilian accounting quote against the actual proposed activity. Free participation can span both Brazil and the US while a first paid test covers a single verified domestic payout route.

For each proposed price calculate sale amount, processing fees, tax responsibility, creator payout, platform commission and refund exposure. For example, a proposed 10% commission would require US$50 in asset sales to generate US$5 in gross platform revenue before costs. The rate is an illustration. Build checkout only if named creators want to list at that price, buyers express concrete demand, the expected margin supports the workload and the owner accepts the costs. Start with hosted seller verification and checkout. Store orders, amounts and currency in minor units, the fee at purchase time, provider event IDs and entitlement changes. Reconcile a purchase, refund and payout. Repeated or reordered webhook deliveries must not duplicate money movements or grants.

## Release evidence and ownership

| Check | Who performs it | Release evidence |
| --- | --- | --- |
| Public pages and service | Developer locally, owner on staging | Static build, HTTP and database tests, browser smoke, deployment dry run and deployed download link |
| Identity and privacy | Owner plus two invited testers | Real email receipt, Google return, rejected public signup, second login method, sign-out, access isolation and account deletion |
| Streaming OAuth | Desktop and service developers with authorized tester | Provider registration, permitted scopes, real channel receipt, refresh after expiry, disconnect, outage behavior and desktop resource measurements |
| Creator distribution | Owner, creator and recipient | Package review, unauthorized download denied, installed update, withdrawal and second-stream use |
| Recovery and cost | Owner | Last-known-good deploy, private contact, secret rotation procedure, billing review and weekly support time |
| Money | Owner, accountant and payment provider | Verified domestic payout route, actual fees and reconciled pilot transaction before expanding |

The current automated tests cover the public pages, browser flow with fixtures, Worker contract and database rules. Hosted account flows, platform approvals, desktop pairing, installed asset grants, restores and payments each have their own acceptance evidence. Keep the public documentation usable while a later gate is waiting.

## AI-assisted maintenance

Publish versioned Markdown from the same source used by the site. Use small typed request contracts and deterministic fixtures that can run without an account. A maintainer can ask for an explanation of a failing test, regenerate the site and inspect the diff. User identity, consent, grants and payment decisions remain ordinary application rules. Keep the existing optional read-only MCP adapter for diagnostics. Add another tool when a repeated operator task warrants one.
