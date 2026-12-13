import { beaconCall } from "./beacon-client.js"
import { config, FALLBACK_LABEL } from "./config.js"

function escapeHtml(text = "") {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

function pad(value, width) {
  return String(value).padEnd(
    width,
    " "
  )
}

/*
 * Sums either:
 *
 * {
 *   atlanta: 88,
 *   london: 10
 * }
 *
 * or:
 *
 * {
 *   atlanta_atleagle: { count: 38 }
 * }
 */
function sumCounterMap(
  counterMap = {}
) {
  return Object.values(
    counterMap
  ).reduce((total, entry) => {
    if (
      typeof entry === "number"
    ) {
      return total + entry
    }

    return (
      total +
      (Number(entry?.count) || 0)
    )
  }, 0)
}


export function createStats(env) {
  async function getStatsData() {
    if (env.BEACON_STATE) {
      const {counters,last}=await beaconCall(env,"counters")
      const values={...counters,last_scan_at:last.at,last_scan_label:last.label,last_scan_url:last.url}
      return createStats({RUFF_KV:{get:async key=>Array.isArray(key)?new Map(key.map(k=>[k,values[k]??null])):values[key]??null}}).getStatsData()
    }
    const stats = {
      allTime: {
        total: 0,
        cityCounts: {},
        venueCounts: {},
        eventCounts: {}
      },
      session: {
        total: 0,
        cityCounts: {},
        venueCounts: {},
        eventCounts: {}
      },
      lastScanAt:
        await env.RUFF_KV.get(
          "last_scan_at"
        ),
      lastScanLabel:
        await env.RUFF_KV.get(
          "last_scan_label"
        ),
      lastScanUrl:
        await env.RUFF_KV.get(
          "last_scan_url"
        )
    }

    stats.allTime.total = parseInt(
      (await env.RUFF_KV.get(
        "all_scan_total"
      )) || "0",
      10
    )

    stats.session.total = parseInt(
      (await env.RUFF_KV.get(
        "session_scan_total"
      )) || "0",
      10
    )

    const keys = []

    for (
      const [cityKey, city] of Object.entries(
        config
      )
    ) {
      keys.push(
        `all_scan_city_${cityKey}`,
        `session_scan_city_${cityKey}`
      )

      for (
        const [venueKey, venue] of Object.entries(
          city.venues
        )
      ) {
        keys.push(
          `all_scan_venue_${cityKey}_${venueKey}`,
          `session_scan_venue_${cityKey}_${venueKey}`
        )

        for (
          const [eventKey] of Object.entries(
            venue.events
          )
        ) {
          keys.push(
            `all_scan_event_${cityKey}_${venueKey}_${eventKey}`,
            `session_scan_event_${cityKey}_${venueKey}_${eventKey}`
          )
        }
      }
    }

    const lookup = Object.create(null)
    for (let offset = 0; offset < keys.length; offset += 100) {
      const batch = keys.slice(offset, offset + 100)
      const values = await env.RUFF_KV.get(batch)
      for (const key of batch) lookup[key] = parseInt(values.get(key) || "0", 10) || 0
    }

    for (
      const [cityKey, city] of Object.entries(
        config
      )
    ) {
      stats.allTime.cityCounts[
        cityKey
      ] =
        lookup[
          `all_scan_city_${cityKey}`
        ] || 0

      stats.session.cityCounts[
        cityKey
      ] =
        lookup[
          `session_scan_city_${cityKey}`
        ] || 0

      for (
        const [venueKey, venue] of Object.entries(
          city.venues
        )
      ) {
        const venueCounterKey =
          `${cityKey}_${venueKey}`

        stats.allTime.venueCounts[
          venueCounterKey
        ] = {
          count:
            lookup[
              `all_scan_venue_${cityKey}_${venueKey}`
            ] || 0
        }

        stats.session.venueCounts[
          venueCounterKey
        ] = {
          count:
            lookup[
              `session_scan_venue_${cityKey}_${venueKey}`
            ] || 0
        }

        for (
          const [eventKey] of Object.entries(
            venue.events
          )
        ) {
          const eventCounterKey =
            `${cityKey}_${venueKey}_${eventKey}`

          stats.allTime.eventCounts[
            eventCounterKey
          ] = {
            count:
              lookup[
                `all_scan_event_${cityKey}_${venueKey}_${eventKey}`
              ] || 0
          }

          stats.session.eventCounts[
            eventCounterKey
          ] = {
            count:
              lookup[
                `session_scan_event_${cityKey}_${venueKey}_${eventKey}`
              ] || 0
          }
        }
      }
    }

    return stats
  }

  function buildStatsTable(stats) {
    const lines = []

    /*
     * The master total includes every recorded
     * scan. The mapped total includes only city
     * keys that still exist in the current config.
     *
     * A nonzero difference represents legacy,
     * renamed, removed, or otherwise unmapped
     * scan records.
     */
    const allTimeMapped =
      sumCounterMap(
        stats.allTime.cityCounts
      )

    const sessionMapped =
      sumCounterMap(
        stats.session.cityCounts
      )

    const allTimeUnmapped =
      stats.allTime.total -
      allTimeMapped

    const sessionUnmapped =
      stats.session.total -
      sessionMapped

    lines.push("🐾 Ruff Beacon Stats")
    lines.push("")

    lines.push(
      `All-time total  : ${stats.allTime.total}`
    )
    lines.push(
      `All-time mapped : ${allTimeMapped}`
    )
    lines.push(
      `Legacy/unmapped : ${allTimeUnmapped}`
    )

    lines.push("")

    lines.push(
      `Session total   : ${stats.session.total}`
    )
    lines.push(
      `Session mapped  : ${sessionMapped}`
    )
    lines.push(
      `Session unmapped: ${sessionUnmapped}`
    )

    lines.push("")

    lines.push(
      `Last scan UTC   : ${
        stats.lastScanAt || "None"
      }`
    )
    lines.push(
      `Last target     : ${
        stats.lastScanLabel ||
        FALLBACK_LABEL
      }`
    )

    if (stats.lastScanUrl) {
      lines.push(
        `Last URL        : ${stats.lastScanUrl}`
      )
    }

    lines.push("")
    lines.push("CITY")

    lines.push(
      `${pad("Name", 22)} ${pad(
        "All",
        6
      )} ${pad("Session", 7)}`
    )

    lines.push(
      `${"-".repeat(22)} ${"-".repeat(
        6
      )} ${"-".repeat(7)}`
    )

    for (
      const [cityKey, city] of Object.entries(
        config
      )
    ) {
      lines.push(
        `${pad(
          `${city.emoji} ${city.label}`,
          22
        )} ${pad(
          stats.allTime.cityCounts[
            cityKey
          ] || 0,
          6
        )} ${pad(
          stats.session.cityCounts[
            cityKey
          ] || 0,
          7
        )}`
      )
    }

    lines.push("")
    lines.push("VENUE")

    lines.push(
      `${pad("Venue", 34)} ${pad(
        "All",
        6
      )} ${pad("Session", 7)}`
    )

    lines.push(
      `${"-".repeat(34)} ${"-".repeat(
        6
      )} ${"-".repeat(7)}`
    )

    for (
      const [cityKey, city] of Object.entries(
        config
      )
    ) {
      for (
        const [venueKey, venue] of Object.entries(
          city.venues
        )
      ) {
        const key =
          `${cityKey}_${venueKey}`

        lines.push(
          `${pad(
            `${venue.emoji} ${city.label} → ${venue.label}`,
            34
          )} ${pad(
            stats.allTime.venueCounts[
              key
            ]?.count || 0,
            6
          )} ${pad(
            stats.session.venueCounts[
              key
            ]?.count || 0,
            7
          )}`
        )
      }
    }

    lines.push("")
    lines.push("EVENT")

    lines.push(
      `${pad("Event", 46)} ${pad(
        "All",
        6
      )} ${pad("Session", 7)}`
    )

    lines.push(
      `${"-".repeat(46)} ${"-".repeat(
        6
      )} ${"-".repeat(7)}`
    )

    for (
      const [cityKey, city] of Object.entries(
        config
      )
    ) {
      for (
        const [venueKey, venue] of Object.entries(
          city.venues
        )
      ) {
        for (
          const [eventKey, event] of Object.entries(
            venue.events
          )
        ) {
          const key =
            `${cityKey}_${venueKey}_${eventKey}`

          lines.push(
            `${pad(
              `${event.emoji} ${city.label} → ${venue.label} → ${event.label}`,
              46
            )} ${pad(
              stats.allTime.eventCounts[
                key
              ]?.count || 0,
              6
            )} ${pad(
              stats.session.eventCounts[
                key
              ]?.count || 0,
              7
            )}`
          )
        }
      }
    }

    const report = lines.join("\n")
    // Telegram applies its message limit after decoding HTML entities.
    if (report.length <= 4096) return [`<pre>${escapeHtml(report)}</pre>`]

    const messages = []
    let section = []
    const flush = () => {
      if (section.length) messages.push(`<pre>${escapeHtml(section.join("\n"))}</pre>`)
      section = []
    }
    for (const line of lines) {
      if (["CITY", "VENUE", "EVENT"].includes(line) || escapeHtml([...section, line].join("\n")).length > 3900) flush()
      section.push(line)
    }
    flush()
    return messages
  }

  async function resetSessionCounts() {
    const puts = [
      env.RUFF_KV.put(
        "session_scan_total",
        "0"
      )
    ]

    for (
      const [cityKey, city] of Object.entries(
        config
      )
    ) {
      puts.push(
        env.RUFF_KV.put(
          `session_scan_city_${cityKey}`,
          "0"
        )
      )

      for (
        const [venueKey, venue] of Object.entries(
          city.venues
        )
      ) {
        puts.push(
          env.RUFF_KV.put(
            `session_scan_venue_${cityKey}_${venueKey}`,
            "0"
          )
        )

        for (
          const [eventKey] of Object.entries(
            venue.events
          )
        ) {
          puts.push(
            env.RUFF_KV.put(
              `session_scan_event_${cityKey}_${venueKey}_${eventKey}`,
              "0"
            )
          )
        }
      }
    }

    await Promise.all(puts)
  }

  return { getStatsData, buildStatsTable, resetSessionCounts }
}
