import { beaconCall } from "./beacon-client.js"
import { config } from "./config.js"

export async function publicMapStats(request, env) {
  const headers = { "Cache-Control": "no-store" }
  try {
    const { year, all, annual } = await beaconCall(env, "map_counts")
    const counts = key => ({ all: all[key] ?? 0, year: annual[key] ?? 0 })
    const cities = Object.entries(config).map(([cityKey, city]) => ({
      name: city.label,
      ...counts(`city_${cityKey}`),
      venues: Object.entries(city.venues).map(([venueKey, venue]) => ({
        name: venue.label,
        ...counts(`venue_${cityKey}_${venueKey}`),
        events: Object.entries(venue.events).map(([eventKey, event]) => ({
          name: event.label,
          ...counts(`event_${cityKey}_${venueKey}_${eventKey}`),
        })),
      })),
    }))
    const total = counts("total")
    const unmapped = {
      all: total.all - cities.reduce((sum, city) => sum + city.all, 0),
      year: total.year - cities.reduce((sum, city) => sum + city.year, 0),
    }
    const updatedAt = new Date(Math.floor(Date.now() / 60000) * 60000).toISOString()
    headers["Content-Type"] = "application/json"
    headers["Cache-Control"] = "public, max-age=30"
    return new Response(request.method === "HEAD" ? null :
      JSON.stringify({ year, updatedAt, total, unmapped, cities }), { headers })
  } catch {
    return new Response("Map stats unavailable", { status: 503, headers })
  }
}
