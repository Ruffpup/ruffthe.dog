# Ruff Beacon Telegram Worker

Private Telegram control panel for the Ruff NFC beacon. It shares the `RUFF_KV`
namespace with `ruff-tap-worker`. The public NFC redirect, venue URLs and existing
selection and counter keys are unchanged in v1.1.1.

## v2.1.0: Interactive scheduling

Open `/schedule`, or tap **Schedule Redirect** on the city selector or after
saving a destination. Choose Atlanta, London or UTC, then a date, hour, minute
(in five-minute increments), and a city/venue/event or favorite. The preview
shows both the local time and UTC; it does not alter the current redirect.
Confirm to create the scheduled redirect. A past or nonexistent local time is
rejected; for a repeated DST hour the two possible UTC times are presented.
Dates can be browsed in two-week pages for the next year. Cancel closes the
unsaved draft; a pending schedule has a separate cancel confirmation. The
existing `/schedule <ISO timestamp> <city:venue:event>` syntax still supports
arbitrary minutes and seconds. One pending schedule is supported.

If both v2.0.0 workers are already deployed and their data migration was
verified, deploy **only** the Telegram worker for this update. There are no
changes to the tap worker, storage schema, migration tag, or secrets. If v2.0.0
has not been deployed at all, follow the coordinated migration below, deploying
the tap worker once and skipping straight to Telegram v2.1.0. Never redeploy the
legacy worker to reinitialize the already-migrated database.

```powershell
npm.cmd test -- --run
npm.cmd run deploy
```

## v2.0.0: coordinated migration and deployment

This is a two-worker release. `ruff-tap-worker` hosts one SQLite-backed Durable
Object (`BeaconState`) and `ruff-telegram-worker` calls it via its cross-worker
binding. Every counted scan, redirect change, reset, favorite change, archive,
and schedule mutation is committed in a synchronous storage transaction. The
existing KV namespace is retained read-only as the initialization source and a
fallback redirect if the object is unavailable. No old KV keys are deleted.

### Important migration precautions (read before deploying)

Legacy KV is eventually consistent; a perfectly lossless cutover cannot be
promised if scans or bot changes take place during the switch. Choose a quiet
window. Stop changing the redirect, favorites or session in Telegram, avoid
using the NFC beacon, and allow at least two minutes for old KV writes to settle.
Record `/count`, `/stats`, `/status`, `/favorites` and `/recent` before upgrading.
If anyone can still scan the NFC URL during this time, there is a chance of
missing a late legacy increment. Do not migrate during an event.

1. From the repository root, run the two local suites:
   ```powershell
   npm.cmd --prefix ruff-tap-worker test
   npm.cmd --prefix ruff-telegram-worker test -- --run
   ```
2. Check the existing `ruff-tap-worker` routes in the Cloudflare dashboard.
   Its Wrangler config intentionally retains the previous route-less setup;
   do not delete or replace the dashboard's existing tap routes.
3. Deploy **tap first** to create the new SQLite Durable Object namespace:
   ```powershell
   cd "$HOME\Documents\dev\ruffthe.dog\ruff-tap-worker"
   & ..\ruff-telegram-worker\node_modules\.bin\wrangler.cmd deploy
   ```
   Confirm `BeaconState` is listed and the old routes remain active. Do not use
   the old Telegram worker to change any setting after this step.
4. Deploy Telegram second, using its existing secrets:
   ```powershell
   cd "$HOME\Documents\dev\ruffthe.dog\ruff-telegram-worker"
   npm.cmd run deploy
   ```
   Do not run `release:major` (version already bumped).
5. Send `/status` and `/count` in the private chat. This initializes the singleton
   if a tap has not initialized it already. Compare against the recorded
   pre-cutover totals, selected destination, favorites and recent list. If the
   totals are different and no known scans occurred, stop and investigate; do not
   reset or delete the Durable Object. `/stats` should show the same categories,
   including the total for retired/unmapped counters.
6. Test a single real NFC tap and confirm `/count` increases by exactly one in
   both totals. Verify `/session`, `/history`, `/export`, and `/schedule`.
   Try scheduling a future change and cancel it immediately, without changing
   your live redirect or resetting the session. An intentional `/reset` will
   archive the active session and start a new one; old reset buttons are rejected.

No Telegram token, webhook secret, or NFC URL changes are needed. The initialization
reads every legacy counter prefix with pagination and refuses invalid numeric
values rather than overwriting totals. It imports last scan details, the selected
redirect, favorites and recent destinations. The start time of the existing
legacy session is unknown and remains explicitly unknown. Historical sessions
before the upgrade cannot be reconstructed if they were previously reset.

### New commands

| Command | What it does |
| --- | --- |
| `/session` | Current session number, start time and count. |
| `/history` | Current and ten most recent closed sessions; follow pagination instructions for older ones. |
| `/export` | Private CSV document with all-time, current and up to 100 closed sessions; use the indicated cursor for more. |
| `/destinations` | Lists valid destination codes. |
| `/schedule` | Open interactive scheduling or view the pending redirect. |
| `/schedule 2027-01-01T20:00:00-05:00 atlanta:atleagle:puptea` | Set one future redirect (example only); explicit UTC offset or Z required. |
| `/cancel_schedule` | Cancel pending redirect. |
| `/reset` | Archive current session and reset session counters after a single-use five-minute confirmation. |

One pending one-time redirect is supported; cancel it before scheduling another.
An alarm applies it, with a check on every subsequent operation to handle delayed
alarms. A manual selection does not cancel a pending scheduled change. The time
shown is UTC so you can check the conversion. CSV includes counters by scope and
session ID, with start/end times, and no personal visitor identifiers. Each export
page repeats the all-time and current snapshots; closed sessions are paginated.
Only authenticated owner requests can export or modify state.

### Recovery and known tradeoffs

- A tap waits for the transaction before redirecting. In a storage outage it
  redirects to the last legacy URL if available, otherwise the fallback page;
  that request is not counted. HEAD requests and health checks do not count.
- The formerly public `/tap/status` and `/tap-test/status` endpoints now return a
  generic health response instead of exposing your location and last scan time.
  Use the private Telegram `/status` for detailed information.
- SQLite state becomes authoritative upon first successful initialization. Do
  not roll back to pre-v2 code after accepted new taps or resets: the older
  workers would read stale KV and appear to lose post-cutover increments. Keep
  both workers on a v2-compatible implementation when rolling back/fixing code.
  Never delete the namespace, migration tag, or old KV to recover. Export and
  investigate the SQLite state before considering any manual data recovery.
- Session history is collected from this release onward, with no automatic
  deletion. CSV exports are paginated; previous legacy resets cannot be recovered.
- Unit tests use a simulated transactional store; an actual Cloudflare
  deployment needs a live smoke test to verify the shared binding and alarms.

## v1.2.0 update

- Modular code: `auth.js` for authorization, `config.js` for destinations,
  `keyboards.js` for UI, `telegram.js` for Telegram requests, `storage.js` for
  selection and shortcuts, `stats.js` for reporting, and `index.js` for routing.
- Favorites are explicitly saved by the owner; up to 12 destinations. Select
  the current favorite and run `/unfavorite` to remove it.
- Recent destinations retain up to eight distinct previous selections. History
  begins with this release and is not reconstructed from old scan counters.
- Statistics are split into summary, city, venue and event messages, and the
  counter keys are fetched in batches of up to 100 per KV binding call. All
  existing stat categories and legacy/unmapped totals are retained.
- Two new private KV keys (`beacon_v2_favorites`, `beacon_v2_recent`) store only
  configured destination identifiers. Existing keys are unchanged. A rollback
  to 1.1.1 simply ignores the new keys. Like the existing selection storage,
  shortcuts are eventually consistent; concurrent edits may overwrite changes.

For an existing working 1.1.1 deployment, no new Telegram or Cloudflare secrets
are required. Run `npm.cmd test -- --run`, then `npm.cmd run deploy` from this
worker directory **after review**. The deployment script sets the actual UTC
stamp. Verify `/status`, `/count`, `/stats`, `/beacon`, `/favorites`, and `/recent`.
Do not use `release:minor` because the version is already 1.2.0.

## Commands

| Command | Action |
| --- | --- |
| `/start` or `/beacon` | Open the city, venue and event selector. |
| `/status` | Show the current redirect, last scan and deployed version. |
| `/count` | Show all-time and session totals. |
| `/stats` | Show city, venue and event statistics. |
| `/reset` | Prompt to reset session counters only. |
| `/favorite` | Save the currently selected destination. |
| `/unfavorite` | Remove the currently selected destination from favorites. |
| `/favorites` | Choose a saved favorite. |
| `/recent` | Choose a previous destination. |
| `/last` | Return to the most recent previous destination. |

## Configuration

Keep all secret values outside Git and never paste them into chat or logs.

| Binding | Purpose |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Existing BotFather token (secret). |
| `TELEGRAM_WEBHOOK_SECRET` | Existing secret path segment (secret). |
| `TELEGRAM_WEBHOOK_HEADER_SECRET` | New independent random Telegram webhook header token (secret). |
| `TELEGRAM_ALLOWED_CHAT_ID` | Optional numeric private chat/user ID; defaults to the existing owner ID for backward compatibility. |
| `RUFF_KV` | Existing shared Cloudflare KV namespace configured in Wrangler. |

The worker rejects missing credentials, wrong routes, non-POST requests,
incorrect webhook headers, and commands/callbacks missing the authorized private
chat and sender IDs. Unknown callback options do not mutate storage.

## Local checks

From this worker directory, using the installed dependencies:

```powershell
npm test -- --run
```

The test suite mocks Telegram and KV; it does not use production credentials or
change live data. Do not use the production KV namespace for manual local writes.

## Archived instructions: Upgrade from v1.1.0 to v1.1.1

**Do not deploy the new code until both sides are configured.** The new release
requires the authentication header on every webhook. These steps are intended
for a trusted local PowerShell 7 session authenticated with Wrangler. They do not
reset the beacon or require rewriting an NFC implant.

1. Run the local tests. Confirm you are in `ruff-telegram-worker` and that Wrangler
   targets the existing `ruff-telegram-worker`, not the tap worker.
2. Generate a new random header token and enter it as a Cloudflare secret via the
   standard input prompt. `wrangler secret put` creates and deploys a new version
   of the currently deployed worker, so don't run it after deploying the strict
   v1.1.1 code without configuring Telegram first.

   ```powershell
   $headerSecret = [Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
   $headerSecret | npx wrangler secret put TELEGRAM_WEBHOOK_HEADER_SECRET
   if ($LASTEXITCODE -ne 0) { throw 'Cloudflare secret update failed' }
   ```

3. Register the existing webhook URL with Telegram again, supplying that same
   header token as `secret_token`. Enter the existing bot token and webhook path
   secret when prompted. This uses a POST body rather than adding the secrets to
   shell history. Keep pending updates; do not request a queue purge.

   ```powershell
   $botToken = Read-Host 'Existing Telegram bot token' -MaskInput
   $pathSecret = Read-Host 'Existing webhook path secret' -MaskInput
   $body = @{
     url = "https://ruffthe.dog/telegram/$pathSecret"
     secret_token = $headerSecret
     allowed_updates = @('message', 'callback_query')
   } | ConvertTo-Json -Compress
   try {
     $result = Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$botToken/setWebhook" -ContentType 'application/json' -Body $body -ErrorAction Stop
     if (-not $result.ok) { throw 'Webhook registration failed' }
     Write-Host 'Webhook registration succeeded'
   } catch {
     throw 'Webhook registration failed; verify credentials locally without printing them'
   } finally {
     Remove-Variable botToken,pathSecret,body,headerSecret -ErrorAction SilentlyContinue
   }
   ```

4. Deploy the local patch only when registration succeeds. The deploy script
   regenerates the version and UTC deployment timestamp. Do not run
   `release:patch`, which would bump the version a second time.

   ```powershell
   npm run deploy
   ```

5. In your private bot chat, verify `/status` shows 1.1.1, `/count` and `/stats`
   return the expected totals, and `/beacon` opens the selector. Verify the NFC
   destination without resetting counters or changing the selected venue unless
   you intend to do so.

If the bot fails after deployment, inspect redacted Cloudflare logs and the
webhook registration locally. Roll back to the previous known-working Cloudflare
worker version if necessary, keeping the existing KV namespace. The old worker
ignores the additional Telegram header, so re-registering the old URL without
it should not be necessary. Never delete or recreate KV during recovery.

Official references:
- Telegram setWebhook: https://core.telegram.org/bots/api#setwebhook
- Cloudflare secrets: https://developers.cloudflare.com/workers/configuration/secrets/

## Remaining v2 limitations

- One pending one-time schedule; recurring schedules are not implemented.
- The API dates are in UTC (input accepts explicit offsets). Session history is
  limited to sessions completed after the cutover; previous resets are unknown.
- Legacy KV is not continuously mirrored. Do not downgrade both workers to
  legacy code after cutover. See the v2 recovery instructions above.
