const EVENT_ID = "7a8e28fb9c05fee6c7d3ee1c9d9bfbc0"
export const EVENT_URL = `https://ruffthe.dog/places/welcome/${EVENT_ID}/`
export const EVENT_API = `/telegram/event-welcome/${EVENT_ID}`
const empty = () => ({ visits: 0, guests: [], nextGuest: 1, location: "", address: "", room: "", message: "", pin: null })
const validPin = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180
const text = (value, max) => typeof value === "string" && value.trim().length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) ? value.trim() : null
const guestKey = name => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ")
const publicState = s => ({ visits: s.visits, confirmed: s.guests.length, location: s.location, address: s.address, room: s.room, message: s.message, pin: s.pin })
const DRAFT_TTL = 15 * 60 * 1000
const fields = ["location", "address", "room", "review"]
const maxFieldLength = { location: 200, address: 350, room: 100 }

// Separate SQLite-backed object: no reads or writes to Ruff Beacon or its KV.
export class EventWelcomeState {
  constructor(ctx) { this.storage = ctx.storage }
  operate(op, data = {}) {
    return this.storage.transactionSync(() => {
      const kv = this.storage.kv
      const s = kv.get("event") ?? empty()
      if (op === "status") return publicState(s)
      if (op === "owner") return s
      if (op.startsWith("draft_")) {
        let draft = kv.get("locationDraft")
        if (draft && draft.expires <= Date.now()) { draft = null; kv.put("locationDraft", null) }
        if (op === "draft_start") {
          draft = { token: crypto.randomUUID(), step: "location", values: { location: s.location, address: s.address, room: s.room }, expires: Date.now() + DRAFT_TTL }
          kv.put("locationDraft", draft); return draft
        }
        if (!draft) return null
        if (data.token && data.token !== draft.token) return { error: "That setup has expired. Open /event_location again." }
        if (data.step && data.step !== draft.step) return { error: "That step has already changed. Follow the latest prompt." }
        if (op === "draft_get") return draft
        if (op === "draft_cancel") { kv.put("locationDraft", null); return { canceled: true } }
        if (op === "draft_restart") {
          if (draft.step !== "review" || data.token !== draft.token) return { error: "That setup is no longer ready to restart." }
          draft = { token: crypto.randomUUID(), step: "location", values: { location: s.location, address: s.address, room: s.room }, expires: Date.now() + DRAFT_TTL }
          kv.put("locationDraft", draft); return draft
        }
        if (op === "draft_enter") {
          if (draft.step === "review") return draft
          const field = draft.step
          const value = data.kind === "keep" ? draft.values[field] : data.kind === "skip" ? (field === "room" ? "" : null) : text(data.value, maxFieldLength[field])
          if (value === null || value === undefined || (field !== "room" && !value)) return { ...draft, error: `Enter a valid ${field === "location" ? "hotel or venue name" : field === "address" ? "hotel address" : "room number"}.` }
          draft.values[field] = value
          draft.step = fields[fields.indexOf(field) + 1]
          draft.expires = Date.now() + DRAFT_TTL
          kv.put("locationDraft", draft); return draft
        }
        if (op === "draft_publish") {
          if (draft.step !== "review" || data.token !== draft.token) return { error: "That setup is not ready to publish." }
          Object.assign(s, draft.values, { pin: validPin(data.pin) ? data.pin : null })
          kv.put("event", s); kv.put("locationDraft", null)
          return { published: true, ...publicState(s) }
        }
        return { error: "Unknown location setup operation." }
      }
      if (op === "visit") {
        if (!/^[a-f0-9-]{36}$/i.test(data.id ?? "")) return { error: "Invalid visit." }
        const key = `visit:${data.id.toLowerCase()}`
        if (!kv.get(key)) { kv.put(key, true); s.visits++ }
      } else if (op === "rsvp") {
        const name = text(data.name, 100)
        if (!name || /[\r\n\t]/.test(name)) return { error: "Enter your name or unique pup/Telegram handle." }
        const username = text(data.telegram ?? "", 33)
        if (username === null || (username && !/^@?[a-z0-9_]{1,32}$/i.test(username))) return { error: "Enter a Telegram username, such as @YourUsername, or leave it blank." }
        if (data.groupOptIn !== undefined && typeof data.groupOptIn !== "boolean") return { error: "Invalid attendee group preference." }
        const telegram = username ? `@${username.replace(/^@/, "")}` : ""
        const groupOptIn = data.groupOptIn === true
        if (groupOptIn && !telegram) return { error: "Provide a Telegram username to request a group invitation." }
        if (!s.guests.some(g => guestKey(g.name) === guestKey(name))) {
          if (s.guests.length >= 500) return { error: "The guest list is full. Contact the host." }
          s.guests.push({ id: s.nextGuest++, name, telegram, groupOptIn, confirmedAt: new Date().toISOString() })
        }
      } else if (op === "location") {
        const location = text(data.location, 200), address = text(data.address, 350), room = text(data.room, 100)
        if (location === null || address === null || room === null) return { error: "Invalid location details." }
        Object.assign(s, { location, address, room, pin: validPin(data.pin) ? data.pin : null })
        kv.put("locationDraft", null)
      } else if (op === "room" || op === "message") {
        const value = text(data.value, op === "room" ? 100 : 2000)
        if (value === null) return { error: "Invalid text or too long." }
        s[op] = value
        if (op === "room") kv.put("locationDraft", null)
      } else if (op === "pin") {
        if (!validPin(data)) return { error: "Invalid map coordinates." }
        s.pin = { lat: data.lat, lon: data.lon }
        kv.put("locationDraft", null)
      } else if (op === "remove") {
        if (!s.guests.some(g => g.id === data.id)) return { error: "Guest not found." }
        s.guests = s.guests.filter(g => g.id !== data.id)
      } else return { error: "Unknown operation." }
      kv.put("event", s)
      return publicState(s)
    })
  }
  async fetch(request) {
    const { op, data } = await request.json()
    return Response.json(this.operate(op, data))
  }
}

export async function eventCall(env, op, data) {
  const stub = env.EVENT_WELCOME.get(env.EVENT_WELCOME.idFromName(EVENT_ID))
  const response = await stub.fetch("https://event.internal/", { method: "POST", body: JSON.stringify({ op, data }) })
  if (!response.ok) throw new Error("Event unavailable")
  return response.json()
}

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer" }
const json = (data, status = 200) => Response.json(data, { status, headers })
export async function publicEvent(request, env) {
  try {
    if (request.method === "GET") return json(await eventCall(env, "status"))
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405)
    if (request.headers.get("Origin") !== "https://ruffthe.dog" || !request.headers.get("Content-Type")?.startsWith("application/json")) return json({ error: "Forbidden." }, 403)
    const reader = request.body?.getReader()
    if (!reader) return json({ error: "Missing request." }, 400)
    let body = "", size = 0
    const decoder = new TextDecoder()
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 2048) { await reader.cancel(); return json({ error: "Request too large." }, 413) }
      body += decoder.decode(value, { stream: true })
    }
    let data
    try { data = JSON.parse(body + decoder.decode()) } catch { return json({ error: "Invalid request." }, 400) }
    if (!data || !["visit", "rsvp"].includes(data.action)) return json({ error: "Invalid action." }, 400)
    const result = await eventCall(env, data.action, { id: data.id, name: data.name, telegram: data.telegram, groupOptIn: data.groupOptIn })
    return json(result, result.error ? 400 : 200)
  } catch { return json({ error: "Event service unavailable. Try again shortly." }, 503) }
}

// Owner-triggered, one-time lookup of the public hotel address, not the room.
async function locate(address) {
  if (!address) return null
  try {
    const query = new URLSearchParams({ q: address, format: "jsonv2", limit: "1" })
    const response = await fetch(`https://nominatim.openstreetmap.org/search?${query}`, { headers: { "User-Agent": "ruffthe.dog-event-welcome/1.0 (https://ruffthe.dog)" }, signal: AbortSignal.timeout(5000) })
    if (!response.ok) return null
    const [match] = await response.json()
    const pin = { lat: Number(match?.lat), lon: Number(match?.lon) }
    return validPin(pin) ? pin : null
  } catch { return null }
}

const draftButton = (label, action, draft) => ({ text: label, callback_data: `ew:${action}:${draft.step}:${draft.token}` })
async function sendDraft(send, chatId, draft) {
  if (!draft) return false
  if (!draft.step) { await send(chatId, draft.error || "Location setup expired. Use /event_location to restart."); return true }
  const { step, values } = draft
  let prompt, rows = []
  if (step === "review") {
    prompt = `Review event location before publishing:\n\nHotel / venue: ${values.location}\nAddress: ${values.address}\nRoom: ${values.room || "Not announced"}\n\nAnyone with the link can read these details. Publish them now?`
    rows.push([draftButton("Publish location", "publish", draft), draftButton("Start over", "restart", draft)])
  } else {
    const prompts = { location: "1/3 — What's the hotel or venue name?", address: "2/3 — What's the full public street address?", room: "3/3 — What's the room or suite number?" }
    prompt = prompts[step] + (values[step] ? `\nCurrent: ${values[step]}` : "") + "\nReply with the new value below."
    if (values[step]) rows.push([draftButton("Keep current", "keep", draft)])
    if (step === "room") rows.push([draftButton("No room yet", "skip", draft)])
  }
  rows.push([draftButton("Cancel", "cancel", draft)])
  await send(chatId, (draft.error ? `${draft.error}\n\n` : "") + prompt, { inline_keyboard: rows })
  return true
}

async function publishDraft(env, send, chatId, token) {
  const draft = await eventCall(env, "draft_get", { token })
  if (!draft || draft.error || draft.step !== "review") { await send(chatId, draft?.error || "Location setup expired or is incomplete. Use /event_location."); return }
  const prior = await eventCall(env, "status")
  const pin = prior.address === draft.values.address && prior.pin ? prior.pin : await locate(draft.values.address)
  const result = await eventCall(env, "draft_publish", { token: draft.token, pin })
  if (!result?.published) { await send(chatId, result?.error || "Location setup expired. Use /event_location to restart."); return }
  await send(chatId, `Location published. ${pin ? `Map pin: ${pin.lat}, ${pin.lon}. Please verify it on the page; /event_pin can adjust it.` : "Address saved, but no map pin was found. Use /event_pin latitude longitude."}\n${EVENT_URL}`)
}

export async function handleEventCallback(callback, env, send, answer, chatId, callbackId) {
  if (!callback.startsWith("ew:")) return false
  await answer(callbackId, "Location setup")
  if (!env.EVENT_WELCOME) { await send(chatId, "Event service unavailable."); return true }
  if (callback === "ew:start") return sendDraft(send, chatId, await eventCall(env, "draft_start"))
  const match = /^ew:(keep|skip|cancel|restart|publish):(location|address|room|review):([a-f0-9-]{36})$/.exec(callback)
  if (!match) { await send(chatId, "Unknown setup option. Use /event_location."); return true }
  const [, action, step, token] = match
  const draft = await eventCall(env, "draft_get", { token })
  if (!draft || draft.error || draft.step !== step) { await send(chatId, draft?.error || "That button is no longer active. Follow the latest prompt or use /event_location."); return true }
  if (action === "cancel") {
    const result = await eventCall(env, "draft_cancel", { token, step })
    await send(chatId, result?.canceled ? "Location setup canceled. Published details are unchanged." : result?.error || "Setup expired.")
  } else if (action === "restart" && step === "review") {
    const result = await eventCall(env, "draft_restart", { token, step })
    if (!result) await send(chatId, "Setup expired. Use /event_location.")
    else await sendDraft(send, chatId, result)
  } else if (action === "publish" && step === "review") {
    await publishDraft(env, send, chatId, token)
  } else if ((action === "keep" && step !== "review") || (action === "skip" && step === "room")) {
    const result = await eventCall(env, "draft_enter", { token, step, kind: action })
    if (!result) await send(chatId,"Setup expired. Use /event_location.")
    else await sendDraft(send, chatId, result)
  } else await send(chatId, "That option is not available at this step.")
  return true
}

export async function handleEventCommand(message, env, send, chatId) {
  const [command] = message.split(/\s+/)
  if (!/^\/event(?:_\w+)?$/.test(command)) {
    // Other bot commands keep working; plain text belongs to an active event draft only.
    if (message.startsWith("/") || !env.EVENT_WELCOME) return false
    const draft = await eventCall(env, "draft_enter", { value: message, kind: message === "-" ? "skip" : "text" })
    return sendDraft(send, chatId, draft)
  }
  const arg = message.slice(command.length).trim()
  if (!env.EVENT_WELCOME) { await send(chatId, "Event service unavailable."); return true }
  let result
  switch (command) {
    case "/event":
      await send(chatId, `Event welcome page\n${EVENT_URL}\n\n/event_status - details and counts\n/event_location - guided location setup\n/event_room Room number (or - to clear)\n/event_pin latitude longitude - adjust map\n/event_clear_location - clear hotel, map and room\n/event_message Welcome text (or - to clear)\n/event_guests - confirmed guests and optional contact details\n/event_group - guests who requested an attendee group invitation\n/event_add Name - manually confirm a guest\n/event_remove ID - remove a guest\n\nAnyone with the link can see the location and room. Guest names and Telegram usernames are only shown here.`, { inline_keyboard: [[{ text: "Edit event location", callback_data: "ew:start" }], [{ text: "Open welcome page", url: EVENT_URL }]] })
      return true
    case "/event_status": {
      const s = await eventCall(env, "status")
      await send(chatId, `${EVENT_URL}\n\nLink visits: ${s.visits}\nConfirmed guests: ${s.confirmed}\nLocation: ${s.location || "Not set"}\nAddress: ${s.address || "Not set"}\nRoom: ${s.room || "Not set"}\nMap: ${s.pin ? `${s.pin.lat}, ${s.pin.lon}` : "Not set"}\nWelcome text: ${s.message || "Blank"}`)
      return true
    }
    case "/event_location": {
      if (!arg) return sendDraft(send, chatId, await eventCall(env, "draft_start"))
      const parts = arg.split("|").map(s => s.trim())
      if (parts.length !== 3 || !parts[0] || !parts[1] || text(parts[0],200) === null || text(parts[1],350) === null || text(parts[2],100) === null) {
        await send(chatId, "Use: /event_location Hotel name | full public hotel address | room number (or -)"); return true
      }
      const previous = await eventCall(env, "status")
      const pin = previous.address === parts[1] ? previous.pin : await locate(parts[1])
      result = await eventCall(env, "location", { location: parts[0], address: parts[1], room: parts[2] === "-" ? "" : parts[2], pin })
      if (!result.error) { await send(chatId, `Location saved. ${pin ? `Map pin: ${pin.lat}, ${pin.lon}. Please verify it on the page; /event_pin can adjust it.` : "Address saved, but no map pin was found. Use /event_pin latitude longitude."}\n${EVENT_URL}`); return true }
      break
    }
    case "/event_cancel": {
      const canceled = await eventCall(env, "draft_cancel")
      await send(chatId, canceled?.canceled ? "Location setup canceled. Published details are unchanged." : "No active location setup.")
      return true
    }
    case "/event_room": case "/event_message":
      if (!arg) { await send(chatId, `Use ${command} followed by text, or - to clear it.`); return true }
      result = await eventCall(env, command.slice(7), { value: arg === "-" ? "" : arg }); break
    case "/event_clear_location":
      result = await eventCall(env, "location", { location: "", address: "", room: "", pin: null }); break
    case "/event_pin": {
      const parts = arg.split(/\s+/)
      if (parts.length !== 2 || !parts.every(Boolean)) { await send(chatId, "Use: /event_pin latitude longitude"); return true }
      result = await eventCall(env, "pin", { lat: Number(parts[0]), lon: Number(parts[1]) }); break
    }
    case "/event_guests": case "/event_group": {
      const s = await eventCall(env, "owner")
      const groupOnly = command === "/event_group"
      const guests = groupOnly ? s.guests.filter(g => g.groupOptIn === true && g.telegram) : s.guests
      const heading = groupOnly ? "Attendee group invitation requests" : "Confirmed guests"
      let page = `${heading}: ${guests.length}\n`
      for (const guest of guests) {
        const line = `\n#${guest.id}  ${guest.name}${guest.telegram ? ` — ${guest.telegram}${guest.groupOptIn ? " (group invite requested)" : " (contact only)"}` : ""}`
        if (page.length + line.length > 3800) { await send(chatId, page); page = `${heading} (continued)\n` }
        page += line
      }
      await send(chatId, page); return true
    }
    case "/event_remove":
      if (!/^\d+$/.test(arg)) { await send(chatId, "Use /event_remove ID from /event_guests."); return true }
      result = await eventCall(env, "remove", { id: Number(arg) }); break
    case "/event_add":
      result = await eventCall(env, "rsvp", { name: arg }); break
    default: await send(chatId, "Use /event for event commands."); return true
  }
  await send(chatId, result.error || `Event updated.\n${EVENT_URL}`)
  return true
}
