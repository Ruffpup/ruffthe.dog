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

## Unlisted event welcome page

The standalone `/places/welcome/7a8e28fb9c05fee6c7d3ee1c9d9bfbc0/` page is a static asset, not a Hugo content page, so it is absent from the menu, content lists and Hugo sitemap. It is marked `noindex` and uses a random path. This is **not authentication**: anyone who obtains the link can read the event details, including the room number. Share it only with intended guests.

The page starts with blank welcome text and no location. Its visit counter is independent of Ruff Beacon: one visit per browser tab session, with a persistent server-side deduplication ID. Refreshing the tab does not add a visit. This is a count of visits, not unique people, and link previews that do not run JavaScript are not counted. RSVP names are stored only in the separate EventWelcomeState Durable Object; duplicate normalized names count once, and the owner may remove entries. Guest confirmations are self-reported, not identity-verified.

Deploy only the Telegram Worker (it owns the new event database), then publish the Hugo site. No tap Worker deployment or Beacon destination changes are required.

```powershell
cd ruff-telegram-worker
npm.cmd run deploy
```

In your existing private Telegram bot chat, use:

| Command | Purpose |
| --- | --- |
| `/event` | Show commands and share link |
| `/event_status` | View details, visit and guest counts |
| `/event_location` | Start guided hotel, address, and room setup, then review and publish; also available from the `/event` menu |
| `/event_location Hotel name \| full public hotel address \| room number` | Optional one-line shortcut to set location and attempt to find the map pin |
| `/event_cancel` | Cancel an active guided location setup |
| `/event_room 1234` | Update room independently (`-` clears it) |
| `/event_pin 33.76 -84.39` | Manually set/correct map coordinates (example only) |
| `/event_clear_location` | Clear hotel, address, map and room |
| `/event_message Welcome text` | Update body copy (`-` clears it) |
| `/event_guests` | View names, IDs, optional Telegram usernames and group invitation preferences privately |
| `/event_group` | View only guests who opted in to an attendee Telegram group invitation (manual invitations) |
| `/event_add Pup Name` | Manually confirm a guest |
| `/event_remove 2` | Remove the guest with ID 2 |

Only the public hotel address is sent to OpenStreetMap's Nominatim geocoder upon a location update; do not include private addresses or room numbers in the address field. Verify the resulting map pin or correct it manually. The page reloads live state every 30 seconds, without requiring a new site publish for updates.

The guided setup keeps unpublished changes private for up to 15 minutes between steps. Reply with the hotel, address and room when prompted, or use the Keep current and No room yet buttons. Publishing requires explicit confirmation; Cancel discards the draft without touching the live details. Other slash commands remain available while setting up the event.

RSVPs may include an optional Telegram username for event questions. The group-invitation checkbox is separate, unchecked by default, and requires a username. Neither field is required to confirm attendance. Contact details and group preferences are never returned by the public API; the host can view them through the owner-only Telegram commands above. Guests are not automatically added to a group. Repeat submissions with the same normalized name do not modify an existing guest's contact details or consent; the host can remove a record if the guest requests a new RSVP.
