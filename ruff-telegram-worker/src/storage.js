import { beaconCall } from "./beacon-client.js"
import { getEvent, getSelectionParts, buildSelectionLabel, FALLBACK_CITY, FALLBACK_VENUE, FALLBACK_EVENT, FALLBACK_URL, FALLBACK_LABEL } from "./config.js"

export function createStorage(env) {
  // Legacy path remains for the v1 regression test harness only; the deployed
  // worker always has BEACON_STATE and never updates legacy counter storage.
  if (env.BEACON_STATE) {
    const getCurrentSelection = async () => (await beaconCall(env,"status")).selection
    const saveSelection = async (cityKey,venueKey,eventKey) => {
      const {city,venue,event} = getSelectionParts(cityKey,venueKey,eventKey)
      if (!city || !venue || !event) return null
      const label=buildSelectionLabel(cityKey,venueKey,eventKey)
      await beaconCall(env,"select",{selection:{cityKey,venueKey,eventKey,currentUrl:event.url,currentLabel:label}})
      return {city,venue,event,label}
    }
    return {
      getCurrentSelection,saveSelection,
      saveFallbackSelection:()=>saveSelection(FALLBACK_CITY,FALLBACK_VENUE,FALLBACK_EVENT),
      readList:async kind=>(await beaconCall(env,kind)).filter(x=>getEvent(x.cityKey,x.venueKey,x.eventKey)),
      changeFavorite:remove=>beaconCall(env,"favorite",{remove})
    }
  }
  async function getCurrentSelection() {
    const currentSelectionRaw =
      await env.RUFF_KV.get(
        "current_selection"
      )

    if (currentSelectionRaw) {
      try {
        const parsed = JSON.parse(
          currentSelectionRaw
        )

        return {
          cityKey:
            parsed.cityKey ||
            FALLBACK_CITY,
          venueKey:
            parsed.venueKey ||
            FALLBACK_VENUE,
          eventKey:
            parsed.eventKey ||
            FALLBACK_EVENT,
          currentUrl:
            parsed.currentUrl ||
            FALLBACK_URL,
          currentLabel:
            parsed.currentLabel ||
            FALLBACK_LABEL
        }
      } catch (error) {
        console.error(
          "Failed to parse current_selection",
          error
        )
      }
    }

    const [
      cityKey,
      venueKey,
      eventKey,
      currentUrl,
      currentLabel
    ] = await Promise.all([
      env.RUFF_KV.get("current_city"),
      env.RUFF_KV.get("current_venue"),
      env.RUFF_KV.get("current_event"),
      env.RUFF_KV.get("current_url"),
      env.RUFF_KV.get("current_label")
    ])

    return {
      cityKey:
        cityKey || FALLBACK_CITY,
      venueKey:
        venueKey || FALLBACK_VENUE,
      eventKey:
        eventKey || FALLBACK_EVENT,
      currentUrl:
        currentUrl || FALLBACK_URL,
      currentLabel:
        currentLabel ||
        FALLBACK_LABEL
    }
  }

  async function saveSelection(
    cityKey,
    venueKey,
    eventKey
  ) {
    const { city, venue, event } =
      getSelectionParts(
        cityKey,
        venueKey,
        eventKey
      )

    if (!city || !venue || !event) {
      return null
    }

    const label =
      buildSelectionLabel(
        cityKey,
        venueKey,
        eventKey
      )

    const selection = {
      cityKey,
      venueKey,
      eventKey,
      currentUrl: event.url,
      currentLabel: label
    }

    const previous = await getCurrentSelection()
    await Promise.all([
      env.RUFF_KV.put(
        "current_city",
        cityKey
      ),
      env.RUFF_KV.put(
        "current_venue",
        venueKey
      ),
      env.RUFF_KV.put(
        "current_event",
        eventKey
      ),
      env.RUFF_KV.put(
        "current_url",
        event.url
      ),
      env.RUFF_KV.put(
        "current_label",
        label
      ),
      env.RUFF_KV.put(
        "current_selection",
        JSON.stringify(selection)
      )
    ])

    try {
      if (selectionKey(previous) !== selectionKey(selection)) {
        const recent = await readList("recent")
        const next = [previous, ...recent].filter(item => validSelection(item) && selectionKey(item) !== selectionKey(selection))
        await writeList("recent", uniqueSelections(next).slice(0, 8))
      }
    } catch {
      console.error("Recent destination update failed")
    }
    return { city, venue, event, label }
  }

  async function saveFallbackSelection() {
    return saveSelection(
      FALLBACK_CITY,
      FALLBACK_VENUE,
      FALLBACK_EVENT
    )
  }


  const selectionKey = item => [item?.cityKey, item?.venueKey, item?.eventKey].join(":")
  const validSelection = item => !!getEvent(item?.cityKey, item?.venueKey, item?.eventKey)
  const uniqueSelections = items => [...new Map(items.map(item => [selectionKey(item), item])).values()]
  const listKey = kind => `beacon_v2_${kind}`
  async function readList(kind) {
    const raw = await env.RUFF_KV.get(listKey(kind))
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? uniqueSelections(parsed.filter(validSelection)).slice(0, kind === "favorites" ? 12 : 8) : []
    } catch { return [] }
  }
  async function writeList(kind, items) {
    await env.RUFF_KV.put(listKey(kind), JSON.stringify(items.map(({cityKey, venueKey, eventKey}) => ({cityKey, venueKey, eventKey}))))
  }
  async function changeFavorite(remove = false) {
    const current = await getCurrentSelection()
    if (!validSelection(current)) return "Current destination is unavailable. Select a destination first."
    const favorites = await readList("favorites")
    const exists = favorites.some(item => selectionKey(item) === selectionKey(current))
    if (remove && !exists) return "This destination is not a favorite."
    if (!remove && exists) return "This destination is already a favorite."
    if (!remove && favorites.length >= 12) return "Favorites are full (12). Remove one first with /unfavorite."
    await writeList("favorites", remove ? favorites.filter(item => selectionKey(item) !== selectionKey(current)) : [current, ...favorites])
    return remove ? "Favorite removed." : "Current destination added to favorites."
  }
  return { getCurrentSelection, saveSelection, saveFallbackSelection, readList, changeFavorite }
}
