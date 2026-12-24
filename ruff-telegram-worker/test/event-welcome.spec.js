import { describe, it, expect, vi } from "vitest"
import worker from "../src/index.js"
import { EventWelcomeState, EVENT_API, eventCall, handleEventCommand, handleEventCallback } from "../src/event-welcome.js"

function harness() {
  const data = new Map()
  const storage = { kv: { get: k => structuredClone(data.get(k)), put: (k,v) => data.set(k,structuredClone(v)) }, transactionSync: fn => fn() }
  const obj = new EventWelcomeState({ storage })
  const env = { EVENT_WELCOME: { idFromName: n => n, get: () => ({ fetch: (url, init) => obj.fetch(new Request(url, init)) }) }, TELEGRAM_WEBHOOK_SECRET: "path", TELEGRAM_WEBHOOK_HEADER_SECRET: "header", TELEGRAM_BOT_TOKEN: "fake", TELEGRAM_ALLOWED_CHAT_ID: "42", BEACON_STATE: { get: () => { throw Error("Beacon must not be touched") } } }
  return { env, obj }
}
const request = body => new Request(`https://ruffthe.dog${EVENT_API}`, body ? { method: "POST", headers: { Origin: "https://ruffthe.dog", "Content-Type": "application/json" }, body: JSON.stringify(body) } : {})

describe("independent event welcome", () => {
  it("counts an event visit once per id and doesn't touch Beacon", async () => {
    const { env } = harness(), id = crypto.randomUUID()
    await Promise.all([worker.fetch(request({ action: "visit", id }), env), worker.fetch(request({ action: "visit", id }), env)])
    await worker.fetch(request({ action: "visit", id: crypto.randomUUID() }), env)
    expect(await (await worker.fetch(request(), env)).json()).toMatchObject({ visits: 2, confirmed: 0, message: "", address: "" })
  })
  it("deduplicates guest names and keeps the roster private", async () => {
    const { env } = harness()
    for (const name of ["Pup One", " pup  ONE ", "Pup Two"]) await worker.fetch(request({ action: "rsvp", name }), env)
    const result = await (await worker.fetch(request(), env)).json()
    expect(result.confirmed).toBe(2); expect(JSON.stringify(result)).not.toContain("Pup One")
    expect((await eventCall(env,"owner")).guests).toHaveLength(2)
    expect((await worker.fetch(request({ action: "owner" }), env)).status).toBe(400)
    expect((await worker.fetch(request({ action: "remove", id: 1 }), env)).status).toBe(400)
    expect((await worker.fetch(request({ action: "rsvp", name: " " }), env)).status).toBe(400)
    await eventCall(env,"remove",{id:1}); expect((await eventCall(env,"status")).confirmed).toBe(1)
  })
  it("records optional Telegram contacts and explicit group consent privately", async () => {
    const { env } = harness(), send = vi.fn(async () => {})
    for (const fields of [
      {name:"No contact"},
      {name:"Contact only", telegram:"ContactPup", groupOptIn:false},
      {name:"Group guest", telegram:"@GroupPup", groupOptIn:true}
    ]) {
      const response = await worker.fetch(request({action:"rsvp", ...fields}),env)
      expect(response.status).toBe(200)
      const data = await response.json()
      expect(data).not.toHaveProperty("guests")
      expect(JSON.stringify(data)).not.toContain("Pup")
    }
    const guests = (await eventCall(env,"owner")).guests
    expect(guests.map(({telegram,groupOptIn}) => ({telegram,groupOptIn}))).toEqual([
      {telegram:"",groupOptIn:false}, {telegram:"@ContactPup",groupOptIn:false}, {telegram:"@GroupPup",groupOptIn:true}
    ])
    await handleEventCommand("/event_guests",env,send,42)
    expect(send.mock.calls[0][1]).toContain("@ContactPup (contact only)")
    expect(send.mock.calls[0][1]).toContain("@GroupPup (group invite requested)")
    await handleEventCommand("/event_group",env,send,42)
    expect(send.mock.calls[1][1]).toContain("@GroupPup")
    expect(send.mock.calls[1][1]).not.toContain("@ContactPup")
    expect(send.mock.calls[1][1]).not.toContain("No contact")
    // A repeat RSVP does not let someone change an existing guest's details or consent.
    await worker.fetch(request({ action:"rsvp", name:"Group guest", telegram:"@DifferentPup", groupOptIn:false }),env)
    expect((await eventCall(env,"owner")).guests[2]).toMatchObject({telegram:"@GroupPup",groupOptIn:true})
    expect((await eventCall(env,"status")).confirmed).toBe(3)
  })
  it("rejects a group request without a username and invalid contact data", async () => {
    const { env } = harness()
    for (const fields of [
      {groupOptIn:true},
      {telegram:"https://t.me/user"},
      {telegram:"@Example",groupOptIn:"true"}
    ]) expect((await worker.fetch(request({action:"rsvp",name:"Guest",...fields}),env)).status).toBe(400)
    expect((await eventCall(env,"status")).confirmed).toBe(0)
  })
  it("rejects cross-origin mutations and unauthorized Telegram commands", async () => {
    const { env } = harness()
    const foreign = new Request(`https://ruffthe.dog${EVENT_API}`, {method:"POST",headers:{Origin:"https://other.test","Content-Type":"application/json"},body:JSON.stringify({action:"rsvp",name:"Someone"})})
    expect((await worker.fetch(foreign,env)).status).toBe(403)
    const forged = new Request("https://ruffthe.dog/telegram/path",{method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"header"},body:JSON.stringify({message:{chat:{id:41,type:"private"},from:{id:41},text:"/event_room 100"}})})
    expect((await worker.fetch(forged,env)).status).toBe(403)
    expect((await eventCall(env,"status")).room).toBe("")
  })
  it("updates hotel, map, room and message using the owner commands", async () => {
    const { env } = harness(), send = vi.fn(async () => {})
    vi.stubGlobal("fetch",vi.fn(async url => { expect(String(url)).toContain("Public+Hotel+Address"); expect(String(url)).not.toContain("Suite"); return Response.json([{lat:"33.76",lon:"-84.39"}]) }))
    try {
      await handleEventCommand("/event_location Hotel | Public Hotel Address | Suite 42",env,send,42)
      expect(await eventCall(env,"status")).toMatchObject({location:"Hotel",address:"Public Hotel Address",room:"Suite 42",pin:{lat:33.76,lon:-84.39}})
      await handleEventCommand("/event_room 123",env,send,42)
      await handleEventCommand("/event_pin 34 -84",env,send,42)
      await handleEventCommand("/event_message Hello guests!",env,send,42)
      expect(await eventCall(env,"status")).toMatchObject({room:"123",message:"Hello guests!",pin:{lat:34,lon:-84}})
      await handleEventCommand("/event_message -",env,send,42)
      expect((await eventCall(env,"status")).message).toBe("")
      await handleEventCommand("/event_add Manual Guest",env,send,42)
      expect((await eventCall(env,"status")).confirmed).toBe(1)
      await handleEventCommand("/event_clear_location",env,send,42)
      expect(await eventCall(env,"status")).toMatchObject({location:"",address:"",room:"",pin:null})
    } finally { vi.unstubAllGlobals() }
  })
  it("accepts a Telegram update from the configured owner", async () => {
    const { env } = harness()
    vi.stubGlobal("fetch",vi.fn(async () => Response.json({ok:true})))
    try {
      const update = new Request("https://ruffthe.dog/telegram/path",{method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"header"},body:JSON.stringify({message:{chat:{id:42,type:"private"},from:{id:42},text:"/event_room 123"}})})
      expect((await worker.fetch(update,env)).status).toBe(200)
      expect((await eventCall(env,"status")).room).toBe("123")
    } finally { vi.unstubAllGlobals() }
  })
  it("guides location entry and only publishes when the owner confirms", async () => {
    const { env } = harness(), send = vi.fn(async () => {}), answer = vi.fn(async () => {})
    vi.stubGlobal("fetch",vi.fn(async url => { expect(String(url)).toContain("Public+Hotel+Address"); expect(String(url)).not.toContain("Suite"); return Response.json([{lat:"33.76",lon:"-84.39"}]) }))
    try {
      await handleEventCommand("/event_location",env,send,42)
      expect(send.mock.calls.at(-1)[1]).toContain("hotel or venue name")
      const original = await eventCall(env,"draft_get")
      expect(await handleEventCommand("/stats",env,send,42)).toBe(false)
      await handleEventCommand("Hotel",env,send,42)
      await handleEventCommand("Public Hotel Address",env,send,42)
      await handleEventCommand("Suite 42",env,send,42)
      expect(send.mock.calls.at(-1)[1]).toContain("Room: Suite 42")
      expect(await eventCall(env,"status")).toMatchObject({location:"",address:"",room:"",pin:null})
      expect(JSON.stringify(await (await worker.fetch(request(),env)).json())).not.toContain("Suite 42")
      await handleEventCallback(`ew:cancel:location:${original.token}`,env,send,answer,42,"cb")
      expect((await eventCall(env,"draft_get")).step).toBe("review")
      await handleEventCallback(`ew:publish:review:${original.token}`,env,send,answer,42,"cb")
      expect(await eventCall(env,"status")).toMatchObject({location:"Hotel",address:"Public Hotel Address",room:"Suite 42",pin:{lat:33.76,lon:-84.39}})
      expect(await eventCall(env,"draft_get")).toBeNull()
      expect(await handleEventCommand("unrelated text",env,send,42)).toBe(false)
    } finally { vi.unstubAllGlobals() }
  })
  it("keeps existing details, supports skipping the room, and cancels without publishing", async () => {
    const { env } = harness(), send = vi.fn(async () => {}), answer = vi.fn(async () => {})
    await eventCall(env,"location",{location:"Existing Hotel",address:"Existing Address",room:"123",pin:{lat:33,lon:-84}})
    await handleEventCallback("ew:start",env,send,answer,42,"cb")
    const {token} = await eventCall(env,"draft_get")
    await handleEventCallback(`ew:keep:location:${token}`,env,send,answer,42,"cb")
    await handleEventCallback(`ew:keep:address:${token}`,env,send,answer,42,"cb")
    await handleEventCallback(`ew:skip:room:${token}`,env,send,answer,42,"cb")
    expect((await eventCall(env,"draft_get")).values).toEqual({location:"Existing Hotel",address:"Existing Address",room:""})
    await handleEventCallback(`ew:cancel:review:${token}`,env,send,answer,42,"cb")
    expect(await eventCall(env,"draft_get")).toBeNull()
    expect((await eventCall(env,"status")).room).toBe("123")
    await handleEventCallback(`ew:publish:review:${token}`,env,send,answer,42,"cb")
    expect((await eventCall(env,"status")).room).toBe("123")
  })
})
