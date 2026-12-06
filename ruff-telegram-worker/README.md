# Ruff Beacon Telegram Worker

Private Telegram control panel for the Ruff NFC beacon. It shares the `RUFF_KV`
namespace with `ruff-tap-worker`. The public NFC redirect, venue URLs and existing
selection and counter keys are unchanged in v1.1.1.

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

## Known limitations / later releases

- KV counters remain eventually consistent and concurrent scans may lose
  increments. Transaction-safe counting requires a separate coordinated change
  to both workers.
- The existing reset confirmation buttons are not single-use; do not reuse old
  confirmation messages. A robust reset/replay mechanism is a future change.
- Public tap status privacy and transaction-safe counting remain outside this release.
