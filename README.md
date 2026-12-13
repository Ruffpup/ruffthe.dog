# ruffthe.dog

Ruff's personal site

## Update the Ruff Beacon scan map

1. Send `/stats` to Ruff Beacon in Telegram and copy the entire reply.
2. From the repository root in PowerShell, import the clipboard snapshot:

   ```powershell
   $beaconReport = Join-Path ([System.IO.Path]::GetTempPath()) 'ruff-beacon-stats.txt'
   Get-Clipboard -Raw | Set-Content -LiteralPath $beaconReport -Encoding utf8
   node .\scripts\import-beacon-stats.mjs $beaconReport
   ```

3. Review the changes to `static/data/beacon-map.json` and publish the Hugo site as usual. Open `/beacon-map/` to check the snapshot.

The public file contains aggregate city and venue counts for all time and the current session. The map uses city-center pins for configured destinations and includes fallback, cruise, and legacy scans in the totals. The import leaves out last-scan metadata.
