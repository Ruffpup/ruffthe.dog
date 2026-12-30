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

The standalone `https://ruffthe.dog/ruffevents/` directory and individual event pages are absent from the main menu, content lists and Hugo sitemap. They are marked `noindex`. The original long welcome URL redirects to the NFC-friendly directory. The original birthday event remains at `/ruffevents/borkday`; its API and Durable Object ID stay unchanged, preserving existing event data. This is **not authentication**: anyone who obtains or guesses the short link can read public event details. The room number is restricted to a browser holding an active confirmed RSVP receipt and is hidden until released from Telegram. Previously released rooms remain released but now require a confirmed receipt. This is not identity verification; guests can still share information they see. Share it only with intended guests.

The page starts with blank welcome text and no location. Its visit counter is independent of Ruff Beacon: one visit per browser tab session, with a persistent server-side deduplication ID. Refreshing the tab does not add a visit. This is a count of visits, not unique people, and link previews that do not run JavaScript are not counted. Visit counts are owner-only in Telegram (`/event_status`) and excluded from every public API response; the webpage displays confirmed attendance only. RSVP names are stored only in the separate EventWelcomeState Durable Object; duplicate normalized names or Telegram usernames receive a duplicate RSVP message, and the owner may remove entries. Guest confirmations are self-reported, not identity-verified.

Deploy only the Telegram Worker (it owns the new event database), then publish the Hugo site. No tap Worker deployment or Beacon destination changes are required.

### Test locally before publishing

On Windows, run `.\scripts\install-party-preview-shortcut.cmd` once from the repository root.
This creates **Ruff Party - Local Test** on your Windows Desktop (including a
OneDrive-redirected Desktop). Double-click the shortcut to start the server,
open both preview pages and keep its terminal visible. If the server is already
running, it just opens the pages. Do not close the terminal while testing.

From the repository root in a VS Code terminal (Node.js 22+):

```powershell
node --watch scripts/preview-party.mjs
```

Open `http://127.0.0.1:8788/ruffevents/` for the event directory, `http://127.0.0.1:8788/ruffevents/borkday` for the birthday guest page, and
`http://127.0.0.1:8788/_preview/` for the simulated private Telegram chat.
Type `/event` in the simulated chat to test commands and inline buttons; RSVP
or cancel on the guest page to see notifications. Refresh after editing the
page or JavaScript; Node watch mode restarts when imported Worker code changes.
To simulate a group connection, send `/event_group` in the preview chat, choose
Connect Telegram group, then select the demo group.
After an RSVP with a Telegram username, click Join Telegram group chat for that guest, then send `/preview_join @handle` with that guest's handle,
then click Add or Deny. The preview cannot join a real Telegram group.
This uses the real event logic with temporary in-memory storage and a fake
Telegram API. No real event records or bots are touched. It is not a full
Cloudflare or Telegram emulator: geocoding and external Worker requests are
disabled, and test data resets on restart. Stop with Ctrl+C.

Run the Worker test suite before publishing, from the repository root:

```powershell
npm.cmd --prefix ruff-telegram-worker test -- --run
```

Once satisfied, deploy the Worker and commit/push the batch of changes once.

```powershell
cd ruff-telegram-worker
npm.cmd run deploy
```

### Dedicated Ruff Events Telegram bot

Ruff Events has its own bot, while Ruff Beacon stays on the original bot. Both
use the same Worker, but different tokens and authenticated webhook routes.
Party commands and RSVP notifications are sent only to the existing authorized
private owner chat (the same Telegram user ID, in a different bot conversation).
Existing event data and the public welcome URL are unchanged. During cutover,
the old bot retains party controls until all three new credentials are configured.

1. In Telegram, open [@BotFather](https://t.me/BotFather), type `/newbot`,
   choose a name and a unique username ending in `bot`.
2. Open your new bot and press **Start**.
3. Deploy the Telegram Worker using the command above, then in that same
   directory run the setup script:

```powershell
.\setup-party-bot.ps1
```

Paste the **new** BotFather token into the hidden local prompt, not into chat or
source code. The script verifies the bot identity, stores the token plus two
random secrets using Wrangler, registers the bot's webhook, and sets its
command menu. It does not change the Beacon bot or tap worker.
If setup fails, rerun the script with the same new token; do not use the Beacon token.

New confirmed or waitlisted web RSVPs trigger a private message with the
name, optional Telegram handle, group-invite preference and totals, plus
buttons for guest management and the event menu. Retries, duplicate entries,
host RSVPs, page visits, and manual owner entries do not send notifications.
Guest-initiated cancellations also notify the owner privately. One alert covers
the canceled guest or browser group, their former RSVP statuses and optional
Telegram handles, any automatic waitlist promotions, and updated attendance
and preference totals. Repeated cancellations of already removed guests do
not generate alerts. Large groups may be split across several messages.
The current event page supplies the browser's active crew receipts with each
cancellation so the owner alert distinguishes partial and full crew cancellations.
Remaining crew names and confirmed/waitlisted statuses are listed with their
positions in that browser's crew before cancellation, not global roster IDs.
This context is receipt-based, not a permanent group identity, and is not
included in public responses. Older pages still send basic cancellation alerts.
If Telegram is unavailable, the RSVP remains saved; use the guest roster to
verify attendance. The notification is best-effort, not a guaranteed delivery queue.

In your new private Ruff Events bot chat, use:

| Command | Purpose |
| --- | --- |
| `/event` | Show commands and share link |
| `/event_status` | View details, visit and guest counts |
| `/event_title` | Edit the event title with a preview and confirmation; type `-` to restore Welcome |
| `/event_location` | Start guided hotel, address, and room setup, then review and publish; also available from the `/event` menu |
| `/event_location Hotel name \| full public hotel address \| room number` | Optional one-line shortcut to set location and attempt to find the map pin |
| `/event_cancel` | Cancel an active guided location setup |
| `/event_date` | Choose a date from month/day buttons or enter YYYY-MM-DD |
| `/event_time` | Set event start and end times using buttons or custom time text |
| `/event_clear_times` | Prompt to clear published event times |
| `/event_room 1234` | Update room independently (`-` clears it) |
| `/event_pin 33.76 -84.39` | Manually set/correct map coordinates (example only) |
| `/event_clear_location` | Prompt to clear hotel, address, map and room |
| `/event_message Welcome text` | Update body copy (`-` clears it) |
| `/event_guests` | Manage confirmed guests and the waitlist; check in, undo check-in, remove, or add guests |
| `/event_preferences` | View private exact-combination preference totals for confirmed and waitlisted guests |
| `/event_group` | Configure and view opted-in guests' Telegram group requests, and approve or deny pending requests |
| `/event_add Pup Name` | Manually confirm a guest |
| `/event_remove 2` | Prompt to remove the guest currently displayed as number 2 |
| `/event_clear_guests` | Prompt to clear all confirmed and waitlisted guests and their optional contact details |
| `/event_clear_visits` | Prompt to reset the visit count and clear visit receipts |
| `/event_party` | Set party status and open or close RSVPs |
| `/event_capacity` | Set maximum confirmed attendees including Ruff, or no limit |
| `/event_room_visibility` | Release or hide the room number |
| `/event_contact` | Publish or hide an optional Telegram contact |
| `/event_expectations` | Edit a separate multi-message expectations section |
| `/event_archive` | Confirm archive of aggregate stats and reset the page |
| `/event_archives` | View latest 20 archived event summaries privately |

Only the public hotel address is sent to OpenStreetMap's Nominatim geocoder upon a location update; do not include private addresses or room numbers in the address field. Verify the resulting map pin or correct it manually. The page reloads live state every 30 seconds, without requiring a new site publish for updates.

The guided setup keeps unpublished changes private for up to 15 minutes between steps. Reply with the hotel, address and room when prompted, or use the Keep current and No room yet buttons. Publishing requires explicit confirmation; Cancel discards the draft without touching the live details. Other slash commands remain available while setting up the event.

The compact `/event` dashboard shows private counts and current status. Its emoji-labeled categories are Event details (title, welcome, expectations, host contact), Location & timing (hotel, room, pin, date, time), Guests (list, check-ins, add and group invitations), Live controls (party status, RSVP availability, capacity and room visibility), and Admin & archive (history, archive and confirmed resets). Each submenu has an Event menu button to return. Room, map pin, welcome text, manual guest add, event date and event times open guided prompts with Save/Cancel; their slash commands remain available. The date picker supports navigating months, choosing a day, entering an ISO date, and clearing the date. The time picker supports quick start-time buttons, end-time suggestions relative to the selected start, custom times such as `8:30 PM` or `20:30`, and `Until we finish`. Times are displayed in the configured venue time zone (default America/New_York); an end time earlier than the start is labeled next day. The date and times can be set independently; they're hidden until configured.

The welcome-text editor accepts up to 16,000 characters across multiple Telegram messages. Paragraph breaks and emoji are preserved; separate messages are joined with a blank line. Review, undo the last part, continue editing, clear, or cancel before saving. Long previews are split into Telegram-sized messages.

RSVPs may include an optional Telegram username for event questions. The Join Telegram group chat button appears after a confirmed RSVP with a username when a group is connected. Clicking it opts in only that guest; each guest must use their own Telegram account. Existing checkbox opt-ins remain valid. Neither field is required to confirm attendance. Guests may also voluntarily select any combination of Top, Bottom, Vers, and Side, or leave all unchecked. These choices are stored in the guest record, displayed in the owner-only guest list and private RSVP notifications, excluded from the public API and group-invitation list, and removed when the RSVP is removed, canceled, cleared, or archived. Existing RSVPs without role preferences remain valid. The private Preference breakdown screen and new RSVP notifications show mutually exclusive combination totals (such as Top/Vers), with one entry per guest and a Not provided bucket. Confirmed and waitlisted guests are tallied separately, and Ruff is counted separately as host. Contact details and role preferences are never returned to unauthenticated visitors or in ordinary RSVP status responses. The host can view them in Telegram; a guest can retrieve and edit only the RSVP authorized by its secret receipt. Anyone sharing that browser can access its RSVP edit details. Guests are not automatically added to a group. Repeat submissions with the same normalized name do not modify an existing guest's contact details or consent; a guest can instead select Edit RSVP for their existing registration. Changing the Telegram username resets the prior group request and consent; the host receives a private edit notification and must review old group membership manually.

The welcome page prominently asks guests to bookmark it and return on the event day (showing the configured date when available) to check the latest party status, location and room details. A Copy event link button copies the canonical URL; guests use their browser's own bookmark feature. A second reminder remains visible after they RSVP.

### Calendar, guest-only room, RSVP editing and summary

The Add to calendar link downloads a standard `.ics` file once the event date
is set. Set the venue's time zone via Location & timing → Event time zone
(defaults to America/New_York for the Atlanta event). A start time with no end
is exported without an end time; a date without a start becomes an all-day
entry. Overnight end times use the next date. The calendar includes the public
venue/address and page link but never the room number or guest details. It is
a snapshot; guests should return to the page for updates.

Room release requires an active confirmed RSVP receipt, not just the event
link. Waitlisted, cancelled and unregistered guests cannot retrieve it from
the API. A shared browser with a confirmed receipt can see the room, so this
is not a substitute for identity verification. Do not put private room
numbers in public venue, address or welcome text fields.

Each browser-owned RSVP has an Edit RSVP button. It changes only that guest's
name, optional Telegram handle and optional role preferences without changing
their attendance status, check-in, receipt or RSVP count. Edited contact
details are accessible only through that receipt and the owner bot. A changed
Telegram account resets the guest's prior group invitation consent/request;
the owner must review any existing membership or pending group request.
Existing memberships are not automatically removed.

The owner-only Event summary is in Admin & archive (`/event_summary`). It
shows visits, active guest RSVPs, confirmed/waitlisted totals, check-ins, group
approvals and a non-unique RSVP-to-visit ratio. New counters track web and
owner-added RSVPs, guest cancellations and owner removals from the first state
update after deployment. Previously cancelled guests cannot be reconstructed;
existing active guests are recorded as the baseline. Archived events preserve
the aggregate totals without guest names, contact details or the room number.

Normal deployments retain production guest records and all existing event
settings in the same Cloudflare Durable Object. New fields default in place;
do not change the event object identity, rename its storage binding, delete
the object, or run an archive/reset as part of deploying code. The local
preview uses separate temporary data and cannot clear production RSVPs.
Before and after deployment, compare the owner guest list and event summary.

### Details to be determined (TBD)

In Location & timing, choose **Date TBD**, **Time TBD (start and end)**,
**End time TBD**, or **Room TBD** in the corresponding edit and save it.
Typing `TBD` is also supported. End time TBD is distinct from Until we finish.
Missing dates and times display TBD on the guest page; an unknown or unreleased
room displays TBD until it is announced to confirmed guests. Changes never
reset RSVPs. The calendar link stays hidden while the date is unknown; a known
date with no time is exported as a date-only placeholder with TBD in the
calendar description.

### Multiple private events

The dedicated bot's **All events** button (or `/events`) lists owner-only
published events and drafts. The active event is shown on Telegram messages;
`/event` opens its usual controls. Create a draft using **Create event** or
`/event_create slug | Event title`. Choose a short case-insensitive slug of
letters, digits and hyphens (up to 32 characters). Use `/event_slug newslug`
to change the selected event's link; previous aliases are permanently reserved
for that same event. Select **Publish event**, then confirm to enable its link
and open RSVPs. Unpublishing a new event hides the page and API without removing
its guests. Existing archive/reset actions remain explicit and destructive to
the selected event only; use unpublish to retain the full roster.

The original event now lives at `/ruffevents/borkday` while `/ruffevents/` is the
upcoming-event directory. The birthday retains its original event object and
browser receipt keys, without copying or migrating production data. Browsers
with an existing valid birthday RSVP can use Manage an existing RSVP on the
directory even if the event is no longer listed.
`/ruffevents/gunge500` starts as a draft with optional position preferences off.
Each new event has its own durable object and stable API/receipt namespace;
renaming a link does not invalidate RSVPs. Use Event details > Sexual position preferences
to show/hide the optional position checkboxes per event. Existing choices are
retained when hidden. The bot scopes new event buttons and notifications to the
correct event, and old unscoped buttons always resolve to the original event.
Telegram groups must be separate per event.

The directory and named event pages reuse the existing welcome-page template
from the site origin through the Worker route `ruffthe.dog/ruffevents/*`. The
logo is passed through. The directory has no RSVP form or event visit counter.
Only the active, published events explicitly listed by the owner appear there.
The original birthday is listed by default to keep old invitations useful;
all other events default to unlisted. Use `/events`, select the event, and
choose **List on directory** or **Hide from directory**. Listed cards show only
the title, date (a calendar badge on the left) and RSVP status. Confirmed dates
are ordered earliest first, with known start times ordered within the same date
and TBD dates last. Ending an event removes its card automatically;
closing RSVPs or reaching capacity changes the status without removing it.
Archiving clears the listing setting as part of the existing explicit reset.
No deploy is needed for visibility or status changes. The directory updates
on load and once a minute while visible. Draft or unknown individual links
return 404; unlisted published events remain reachable by their specific link.
The directory itself is not linked from the main site's navigation. These are
shareable links, not password-protected invitations. Custom event artwork can
be added separately once designs are available.

### Private Telegram attendee group

Create a private Telegram group and add the dedicated Ruff Events bot as an
administrator with permission to invite users. If join requests have not
already been enabled, open Admin & archive in the bot's private chat and tap
**Repair Telegram group connection** to subscribe the webhook to join requests
without changing credentials. Open `/event_group` and select
**Connect Telegram group**, then use Telegram's group picker to choose the
private group you created with the bot already added. This works without a
group message. The older `/event_connect` command in the actual group as
yourself (not anonymously) is still supported as a fallback.
The bot creates a join-request-only invitation link, associated with this
event, rather than requiring you to paste an ordinary group link. Only one
group is supported per event; archiving resets the association.

Confirmed guests with a Telegram handle can click the receipt-gated Join Telegram group chat button on the guest page. The guest must initiate the join request in Telegram.
Requests using the bot-created link must match an eligible RSVP's Telegram
username; other requests using that link are declined silently. Matching
requests appear only in the owner's private bot chat with Add and Deny
buttons. Duplicate requests do not generate repeat alerts. No one is
automatically admitted. Approval status is tracked privately and shown to the
receipt holder, not public visitors. The status records decisions made through
this bot, not external/manual group membership changes. If an approved RSVP
cancels, the owner receives a reminder to review group membership manually.
Revoke the old group invite link in Telegram when finishing the event; the
archive does not remove members or revoke Telegram links automatically.

The confirmed attendee count always includes Ruff as host. The host appears on the private roster without a remove button and is not double-counted if the RSVP uses Ruff or the host's Telegram handle. Remove and reset buttons require a separate confirmation that expires after five minutes. Clear all guests removes guest names, contact details, and group preferences, but preserves Ruff's automatic host count (one) and the visit count. Clear all visits removes the event's visit receipts and resets its counter to zero, but preserves the guest list. A page that is already open continues to poll without adding a visit; loading or refreshing the page after resetting can record a new visit. Both actions preserve the welcome text, date, time, location, room, map and all Ruff Beacon data.

Guest list numbers are recalculated after removals and waitlist promotions, while internal IDs remain unique and monotonic so an old button cannot remove a different guest. The capacity includes Ruff. New signups wait when full; an opening automatically promotes the earliest waiting guest unless the party is manually marked full or ended. Closing RSVPs blocks new entries, but guests can still manage existing registrations using secret receipts stored in their browser. Each browser can manage up to 32 separate RSVPs, with a fresh name, optional Telegram username, group invitation consent and role preferences for each person. Existing single RSVP receipts are migrated automatically. The browser shows only the names and statuses associated with its receipts and can cancel them individually or all together, without affecting other registrations. Anyone with access to that browser can manage those RSVPs; ordinary status responses do not expose contact details or role preferences; using Edit RSVP reveals them only for the selected receipt. If browser storage is cleared, or an RSVP was manually entered without a receipt, contact the host to cancel. Waitlist promotion is shown on the page and included in owner cancellation alerts, but is not automatically sent to guests through Telegram. The host can check guests in privately; check-ins are not shown on the public page. Ending the party closes RSVPs and hides the room. Archiving saves only aggregate stats, venue, date and schedule privately, removes guest records and resets the page with RSVPs closed. The host count remains one.

The event map uses the same orange-and-yellow paw marker and Leaflet map library as Ruff Beacon. It displays the configured event pin only, not Beacon locations or counts.


### Owner preference editing and waitlist order

For events with sexual position preferences enabled, open **Event details → Sexual position preferences** in the party bot. Set **My preferences** for Ruff, or open **Edit guest preferences** and select the numbered roles button for a guest. Select any combination, then save (or clear and save). Only enter guest preferences with their permission. The confirmed preference breakdown includes Ruff exactly once; no individual preferences or preference totals are published.

Choose **Prioritize Top → Vers → Bottom** in the same settings to order the event's waiting list by the highest applicable selected role: Top, Vers, Bottom, then Side or not provided. Ties retain original signup order. This applies only to the waitlist and future promotions; confirmed RSVPs keep their spots. Choose **Use signup order** to revert to first come, first served. Existing events default to signup order. Turning off preference collection also suspends role-based priority without deleting stored choices.


#### Role capacity percentages

Set the event's overall capacity first (including Ruff), then select **Set Top / Bottom capacity %** in Sexual position preferences. Choose a preset or send two whole percentages (Top first), such as `60 40`. The percentages must total at most 100; use `-` or Turn limits off to disable. Whole-person slots are apportioned to the nearest combined allocation, with the largest fractional remainder receiving extra slots (Top wins an exact tie).

A guest with Vers or both Top and Bottom can fill either allocation and consumes exactly one slot. Guests selecting only Side or no role count toward the Bottom allocation as well as overall capacity. Ruff's preferences count toward the same allocation. Existing confirmed guests are never demoted, even when the allocation is reduced or preferences change. Eligible waitlisted guests are promoted automatically after cancellations, capacity or preference changes; promotion skips guests whose roles cannot fit. If volunteer signup is enabled, waitlisted guests cannot reserve volunteer slots until confirmed. If overall capacity is removed or sexual preferences turned off, saved percentage limits are paused until both are enabled again.

Role capacity percentages, actual slot counts, flexible attendees, remaining role availability and overflow warnings are private to the party bot and are included in Event status, Event summary, preference breakdown and RSVP notifications. An RSVP placed on the waitlist reports whether event capacity or role allocation caused it to the owner.


The **100% Top guests (Ruff separate)** preset (or `100 0`) reserves one host spot within overall event capacity and uses all remaining guest slots for Top-capable guests. Top, Vers, and Top/Bottom qualify; Bottom-only, Side-only, and unspecified preferences waitlist. Ruff's previously selected preferences are unchanged. Existing confirmed guests are grandfathered. Normal allocations continue to include Ruff and count Side-only and unspecified preferences toward the Bottom allocation. This does not change the recorded preferences or the separately configured waitlist priority order.


Whenever role preferences are enabled, the private bot also reports the current confirmed percentage mix, independently of capacity limits. Each attendee counts once in Top, Bottom allocation (including Side or unspecified), or Flexible. The percentages are rounded to tenths and total 100%; waitlisted guests are not included. In 100% Top guests mode, an additional guest-only mix excludes Ruff so the host's separate spot does not skew the guest allocation.


### Ruff Events URL migration (through FWA)

The new canonical public directory and individual event links use `/ruffevents/`. Existing `/ruffparty/` links (including bare paths, old slugs, and query parameters) return a permanent 308 redirect to the corresponding new URL. Keep these redirects and both Worker route prefixes through FWA; do not remove the old routes until the host explicitly confirms. The legacy logo remains available to old cached pages.

**Release order:** deploy the Telegram Worker first, then commit/push the site template move to `static/ruffevents/`. The Worker can load the old origin template while the new site build propagates; after the new template is available, it loads that version. No separate event data migration is needed. The original event Durable Object ID, registry ID, per-event object names, API paths, RSVP receipts/browser localStorage keys, calendar UIDs, and Telegram webhook configuration are unchanged. Test a previous registration using the same browser and an old bookmark after deployment. The existing desktop shortcut still works.


### Permanently delete an event

In the dedicated Telegram bot, open `/events`, select an event, then choose **Delete event** (or send `/event_delete` for the selected event). Confirm within five minutes. This permanently deletes the event's settings, RSVPs, visits, volunteer data, drafts and any archives for that event, revokes the currently connected bot-generated Telegram group invitation, and removes the event from the registry. It does not delete the Telegram group or remove members. A failed cleanup hides the page and reserves the slug until you retry from `/events`. A new event using the same slug or an old alias gets a new identity, so old receipts cannot access the new event. The old identity retains only a non-personal deletion marker to prevent stale requests restoring it. Other events and Ruff Beacon are unchanged.


### Manually promote waitlisted guests

In the Telegram Guests menu, use **Clear waitlist** (or `/event_clear_waitlist`). For events with role preferences enabled, choose role priority (Top → Vers → Bottom → other) or first come, first served for this batch. Non-role events use signup order automatically. Choose a count or All, review the selected guests, and confirm. The choice does not change the default automatic promotion order. This overrides the overall and role capacity limits for that batch only, including when the event is marked full. It does not change capacity settings, RSVP status, or later automatic promotion rules; other waitlisted guests remain waiting. If the reviewed order changes before confirmation, review it again. Ended events must be reopened before manual promotions.


### Waitlist promotion notifications

Manual promotions and automatic promotions caused by cancellations, RSVP edits, capacity changes, preference changes, or reopening the event identify promoted guests in owner-only Telegram reports. A **Message @username** link opens their Telegram conversation so the host can notify them; it does not send a message automatically. Guests without a provided username have no contact button. The event page clearly identifies unconfirmed waitlisted RSVPs, reminds guests to bookmark and check back in the same browser, and displays confirmation when their status changes. Promotion contact details are never returned to public visitors.


### Private SMS arrival contact

Set the optional event-specific host phone in Telegram under Location & timing → Host SMS number, from Room visibility, or with `/event_phone`. Enter a 10-digit US number (normalized to +1) or an international number including +country code; enter `-` to remove it. The room and configured SMS number share the same release control and are only returned to a browser with a confirmed RSVP receipt. The guest page displays a clickable SMS link near the room number. Changing to a new number locks both until the host explicitly releases them again; removing the number does not lock an already released room. Hiding the room or ending the event hides the SMS number. The number is never included in calendar downloads, public directory listings, or archived statistics. Previously viewed details cannot be revoked from screenshots or copies.


### Private arrival instructions

From Telegram Room visibility or Location & timing, choose **Arrival instructions** (or `/event_arrival`). Enter up to 2,000 characters with line breaks and emoji, review and save. The instructions share room release and are returned only to browsers with a confirmed RSVP. Save before releasing or update after release for immediate changes; enter `-` to clear the instructions without hiding the room. Hiding the room, ending the event, or clearing location hides the instructions; clearing location removes them. No instructions are included in public directory or calendar data.
