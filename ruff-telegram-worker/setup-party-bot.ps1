# Run after deploying the upgraded Telegram Worker.
$ErrorActionPreference = 'Stop'
$wrangler = Join-Path $PSScriptRoot 'node_modules\.bin\wrangler.cmd'
if (-not (Test-Path -LiteralPath $wrangler)) {
    throw 'Install the worker dependencies with npm.cmd ci first.'
}

$secureToken = Read-Host 'Paste the NEW Ruff Party BotFather token (not the Beacon token)' -AsSecureString
$token = [System.Net.NetworkCredential]::new('', $secureToken).Password.Trim()
if ($token -notmatch '^\d+:[A-Za-z0-9_-]+$') { throw 'Invalid Telegram bot token format.' }

function Invoke-PartyTelegram($method, $body) {
    try {
        $result = Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$token/$method" -ContentType 'application/json' -Body (ConvertTo-Json -InputObject $body -Depth 10 -Compress)
        if (-not $result.ok) { throw 'Telegram rejected the request.' }
        return $result.result
    } catch {
        # Never print the request URL or raw exception, which may contain the token.
        throw "Telegram $method failed. Check the token and network connection."
    }
}

try {
    $bot = Invoke-PartyTelegram 'getMe' @{}
    Write-Host "Found bot @$($bot.username) ($($bot.first_name))."
    $existing = Invoke-PartyTelegram 'getWebhookInfo' @{}
    if ($existing.url -and $existing.url -notlike 'https://ruffthe.dog/telegram/party/*') {
        throw 'This bot already has a different webhook. Use a new dedicated bot instead.'
    }
    if ((Read-Host 'Confirm this is your NEW Ruff Party bot, not Ruff Beacon (type YES)') -cne 'YES') {
        Write-Host 'Canceled. No settings changed.'
        return
    }
    $pathSecret = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $headerSecret = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    Push-Location -LiteralPath $PSScriptRoot
    try {
        $secrets = @{
            PARTY_TELEGRAM_BOT_TOKEN = $token
            PARTY_TELEGRAM_WEBHOOK_SECRET = $pathSecret
            PARTY_TELEGRAM_WEBHOOK_HEADER_SECRET = $headerSecret
        }
        foreach ($name in $secrets.Keys) {
            $secrets[$name] | & $wrangler secret put $name
            if ($LASTEXITCODE -ne 0) { throw "Could not save Cloudflare secret $name. Rerun setup to retry." }
        }
    } finally { Pop-Location }
    $webhook = "https://ruffthe.dog/telegram/party/$pathSecret"
    $null = Invoke-PartyTelegram 'setWebhook' @{ url = $webhook; secret_token = $headerSecret; allowed_updates = @('message','callback_query','chat_join_request') }
    $info = Invoke-PartyTelegram 'getWebhookInfo' @{}
    if ($info.url -ne $webhook) { throw 'Webhook verification failed. Rerun setup.' }
    $null = Invoke-PartyTelegram 'setMyCommands' @{ commands = @(
        @{command='event';description='Open Ruff Party controls'},
        @{command='event_status';description='Event status and private statistics'},
        @{command='event_title';description='Edit the event title'},
        @{command='event_guests';description='Manage confirmed and waitlisted guests'},
        @{command='event_party';description='Party status and RSVP controls'},
        @{command='event_location';description='Edit event location'},
        @{command='event_group';description='View group invitation requests'},
        @{command='event_archives';description='View past event statistics'}
    ) }
    Write-Host "Ruff Party bot configured: https://t.me/$($bot.username). Open it, press Start, then type /event."
} finally {
    Remove-Variable -Name token,secureToken,pathSecret,headerSecret,secrets,webhook -ErrorAction SilentlyContinue
}
