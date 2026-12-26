# Protected pack pilot

The invite pilot delivers reviewed, static format-1 overlays through **My packs** in Streamerz. The operator publishes one declarative card at a time. The signer generates the HTML from text and colors, sets a restrictive content security policy, and includes zero action files, scripts or requested Streamerz permissions. The normal Studio and local import paths are separate.

## Prepare staging

1. Apply the desktop session, backup and pack migrations to staging. Enable the account pilot and desktop API with the staging Supabase project.
2. Create a staging R2 bucket with public access disabled. Configure the staging Worker's deployment to bind it as `DESKTOP_PACKS`. Keep this binding in the deployment configuration used for subsequent staging releases. [Cloudflare R2 binding guide](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#create-a-binding).
3. Generate an Ed25519 signing key in a protected directory outside the checkouts. The keys in use are `staging-pack-1` (staging only, never pinned in a release build) and `prod-pack-1` (pinned in the desktop's `assets/marketplace-keys.json`). Keep separate keys for each environment and for Windows executable signing.

   ```sh
   umask 077
   openssl genpkey -algorithm ED25519 -out /path/to/private/staging-pack-1.pem
   ```

## Register a release

1. Create an `unlisted` Marketplace listing owned by the creator account with `template_kind = 'pack'` and empty `config` and `permissions`. Use its UUID and version in the signing input. Store storefront text in the listing and keep all artifact data in private R2.
2. Save the reviewed parameters in an input JSON file. Optional `subtitle` accepts plain text, and optional `text_color` and `background_color` accept six-digit hex colors.

   ```json
   {
     "listing_id": "67e56e1a-302a-4e0a-8a15-50695f9c91ec",
     "version": "1.0.0",
     "min_desktop_version": "1.11.0",
     "name": "Break Screen",
     "title": "Be right back",
     "subtitle": "Thanks for watching"
   }
   ```

3. Sign the card to a new directory. Record the printed `object_prefix` and `public_keys`. The output includes `pack.streamerz`, `signed-manifest.json`, and `release.json`.

   ```sh
   node dev/sign-pilot-pack.mjs /path/to/source.json staging-pack-1 /path/to/private/staging-pack-1.pem /path/to/new-output
   ```

4. Upload `pack.streamerz` and `signed-manifest.json` to the private staging bucket using their exact names under the printed prefix. A changed pack needs a new version and prefix. [Wrangler R2 upload commands](https://developers.cloudflare.com/r2/reference/wrangler-commands/#r2-object-put).
5. Insert the fields from `release.json` into `private.marketplace_pack_releases` through the staging database operator account. Update the listing's version if publishing an update. Grant the pack as the creator, by recipient handle, with `PUT /api/marketplace/:id/grants`.
6. Configure `DESKTOP_PACK_PUBLIC_KEYS` on the Worker with the printed public key map. Use the same key ID and raw base64url Ed25519 public key for the trusted desktop build. Set `DESKTOP_PACKS_ENABLED=true` in staging and leave it disabled elsewhere until the packaged build completes verification.

## Verify and withdraw

Test that the creator and grantee can download, an unrelated paired account receives 404, and a revoked device receives 401. Import a pack in the staged Linux and Windows app, open it in OBS, and disconnect the network to verify the installed overlay still renders. Confirm that a corrupted file, wrong signing key and incompatible minimum version produce a readable error.

The download endpoint checks the active device and entitlement before reading storage. It verifies the stored manifest signature and archive SHA-256, caps archives at 4 MiB, and returns a private response with no caching. Each account can request up to 30 pack downloads per ten-minute window.

To withdraw one release, set its `withdrawn_at` timestamp. To revoke one recipient, remove the grant in the Account Hub. To stop all new downloads, disable `DESKTOP_PACKS_ENABLED`. Existing installed overlays continue rendering locally. The pilot uses creator grants, and paid checkout, buyer entitlements, private creator code and per-device content encryption require subsequent release work.

## Free packs (no account, no API)

Free and official packs are signed static files in `public/packs`, served by Cloudflare's static assets without running the Worker. Streamerz lists them in **Overlays > Free packs** for everyone, signed in or not, and checks each one against the pack keys pinned in the app before installing.

1. Write the reviewed source JSON as above, with a new random `listing_id` (`node -e 'console.log(crypto.randomUUID())'`) and an optional plain-text `description`.
2. Sign it with the **production** pack key on your machine. This writes `public/packs/<id>/<version>/`, updates `public/packs/index.json` and records the public key in `public/packs/keys.json`:

   ```sh
   node dev/publish-static-pack.mjs /path/to/source.json prod-pack-1 ~/.config/streamerz-keys/prod-pack-1.pem
   ```

3. Run `npm test` (it verifies every listed pack from the committed files), commit, and deploy. A published version never changes: publish a new version to update a pack. To withdraw one, remove its entry from `index.json`.
