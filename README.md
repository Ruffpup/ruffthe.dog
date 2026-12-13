# ruffthe.dog

Ruff's personal site

## Ruff Beacon scan map

The map fetches public aggregate counts at `/telegram/beacon-map-stats` on load and once a minute. Calendar-year counts roll over at midnight UTC on January 1. Lifetime totals supply the 2026 view because Beacon tracking began that year. Deploy the tap Worker first for annual counting, then the Telegram Worker for the public endpoint, then publish Hugo. Verify the endpoint returns JSON and the map shows a last-updated time.

### Update the saved fallback snapshot

1. Send `/stats` to Ruff Beacon in Telegram and copy the entire reply.
2. From the repository root in PowerShell, import the clipboard snapshot:

   ```powershell
   $beaconReport = Join-Path ([System.IO.Path]::GetTempPath()) 'ruff-beacon-stats.txt'
   Get-Clipboard -Raw | Set-Content -LiteralPath $beaconReport -Encoding utf8
   node .\scripts\import-beacon-stats.mjs $beaconReport
   ```

3. Review the changes to `static/data/beacon-map.json` and publish the Hugo site as usual. Open `/beacon-map/` to check the snapshot.

The public file contains aggregate city, venue, and event counts for all time and the current session. The map uses venue pins and includes fallback, cruise, and legacy scans in the totals. Add new fixed venue locations to `venueLocations` in `static/js/beacon-map.js`. The import leaves out last-scan metadata.
