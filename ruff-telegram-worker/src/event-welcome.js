import { roleAllocation, roleFits, roleCapacityText, parseRoleCapacity, topOnlyMode, roleMixText } from "./event-role-capacity.js"
import { volunteerIds, volunteerOptions, volunteerNames, volunteerSelection, parsePositions, validateVolunteerConfig, volunteerSummary } from "./event-volunteers.js"
import { artworkOperation } from "./event-artwork.js"
import { partyCredentials } from "./auth.js"
import { createTelegram } from "./telegram.js"
import { DEFAULT_EVENT_TIMEZONE, validTimeZone, eventCalendar } from "./event-calendar.js"

import { LEGACY_EVENT_ID as EVENT_ID, BASE_URL, EVENT_PATH, registryOperate, eventIdentity, eventUrl, scopeKeyboard } from "./event-registry.js"
export const EVENT_URL = BASE_URL
export const EVENT_API = `/telegram/event-welcome/${EVENT_ID}`
const empty = () => ({ artworkVersion:null, announcement:"", visits: 0, guests: [], nextGuest: 1, title: "", location: "", address: "", room: "", message: "", pin: null, schedule: null, eventDate: null, timezone:DEFAULT_EVENT_TIMEZONE,calendarUid:null,metrics:null,rolePreferencesEnabled:true,hostRolePreferences:[],rolePriorityEnabled:false,roleCapacity:null,volunteerEnabled:false,volunteerLimit:null,volunteerPositions:[],listed:false,partyStatus: "preparing", rsvpOpen: true, capacity: null, roomReleased: false, hostPhone:"", arrival:"", contact: "", expectations: "", groupChat:null })
const validPin = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180
const text = (value, max) => typeof value === "string" && value.trim().length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) ? value.trim() : null
// Normalize Windows, classic Mac and Unicode paragraph breaks without collapsing whitespace.
const multilineText = (value,max) => {
  if(typeof value!=="string"||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))return null
  const normalized=value.replace(/\r\n?|\u2028/g,"\n").replace(/\u2029/g,"\n\n")
  return normalized.length<=max?normalized:null
}
const isTbd = value => typeof value === "string" && /^(?:tbd|to be determined|-)$/i.test(value.trim())
const roomText = value => isTbd(value) ? "" : text(value,100)
// Store only a normalized SMS destination. US 10-digit numbers get +1;
// international numbers must include their country code with a leading +.
function normalizeHostPhone(value){
  if(typeof value!=="string")return null
  const raw=value.trim();if(raw==="-")return ""
  if(!/^\+?[0-9 ().-]+$/.test(raw))return null
  const compact=raw.replace(/[ ().-]/g,"")
  if(/^\d{10}$/.test(compact))return "+1"+compact
  if(/^1\d{10}$/.test(compact))return "+"+compact
  return /^\+[1-9]\d{7,14}$/.test(compact)?compact:null
}
const guestKey = name => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ")
const isHost = guest => guestKey(guest.name).replace(/^@/, "") === "ruff" || guestKey(guest.name).replace(/^@/, "") === "ruffninja82" || guest.telegram?.toLowerCase() === "@ruffninja82"
const attendingGuests = s => s.guests.filter(g => !isHost(g))
const confirmedGuests = s => attendingGuests(s).filter(g => !g.waiting)
const rolePriority = g => {
  const roles=validatedRoles(g.rolePreferences)||[]
  return roles.includes("Top")?0:roles.includes("Vers")?1:roles.includes("Bottom")?2:3
}
const waitlistedGuests = (s,byRole=s.rolePreferencesEnabled&&s.rolePriorityEnabled) => {
  const guests=attendingGuests(s).filter(g=>g.waiting)
  return guests.sort((a,b)=>(byRole?rolePriority(a)-rolePriority(b):0)||a.id-b.id)
}
const promotionOrderLabel = mode => mode==="role"?"Top → Vers → Bottom → other (signup order within each)":"First come, first served (signup order)"
const numberedRoster = s => [...confirmedGuests(s), ...waitlistedGuests(s)]
const partyStatuses = {preparing:"Preparing",open:"Open for arrivals",full:"At capacity",ended:"Party ended"}
const confirmedCount = s => confirmedGuests(s).length + 1
const atCapacity = s => s.capacity !== null && confirmedCount(s) >= s.capacity
const validReceipt = value => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
const receiptGuest = (s, receipt) => validReceipt(receipt) ? attendingGuests(s).find(g => g.receipt === receipt.toLowerCase()) : null
const validGroupInvite = url => typeof url === "string" && /^https:\/\/t\.me\/(?:\+|joinchat\/)[A-Za-z0-9_-]+$/.test(url)
const eligibleForGroup = (s,g) => Boolean(g && !g.waiting && g.groupOptIn && g.telegram && s.partyStatus !== "ended")
function groupGuestStatus(s,g) {
  if (!g || g.waiting || s.partyStatus === "ended" || !s.groupChat) return {}
  if (!g.telegram) return {groupJoinStatus:"needs_username"}
  if (!g.groupOptIn) return {groupJoinStatus:"available"}
  const status = g.groupRequest?.status || "awaiting"
  return {groupJoinStatus:status,...(status === "awaiting" ? {groupInvite:s.groupChat.invite} : {})}
}
const MAX_BROWSER_RSVPS = 32
function validatedReceipts(receipts) {
  if (!Array.isArray(receipts) || receipts.length < 1 || receipts.length > MAX_BROWSER_RSVPS || !receipts.every(validReceipt)) return null
  const normalized = receipts.map(receipt=>receipt.toLowerCase())
  return new Set(normalized).size === normalized.length ? normalized : null
}
const roleOptions = ["Top", "Bottom", "Vers", "Side"]
function validatedRoles(value) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > roleOptions.length || value.some(role => !roleOptions.includes(role))) return null
  return roleOptions.filter(role => value.includes(role))
}
function roleBreakdown(guests) {
  const counts = new Map()
  let unspecified = 0
  for (const guest of guests) {
    const roles = validatedRoles(guest.rolePreferences)
    if (!roles?.length) { unspecified++; continue }
    const combination = roles.join("/")
    counts.set(combination, (counts.get(combination) || 0) + 1)
  }
  const rows = [...counts].sort(([a,ac],[b,bc])=>bc-ac || a.localeCompare(b)).map(([combination,count])=>`${combination}: ${count}`)
  rows.push(`Not provided: ${unspecified}`)
  return rows.join("\n")
}
const hostRoles = s => validatedRoles(s.hostRolePreferences)||[]
const roleLabel = roles => roles?.length ? roles.join("/") : "Not provided"
const allocation = s => s.rolePreferencesEnabled?roleAllocation(s.capacity,s.roleCapacity,confirmedGuests(s).map(g=>validatedRoles(g.rolePreferences)||[]),hostRoles(s)):null
const waitsForRole = (s,roles) => !roleFits(allocation(s),roles)
const mustWait = (s,roles) => atCapacity(s)||s.partyStatus==="full"||waitsForRole(s,roles)
const capacityText = s => {
  if(!s.rolePreferencesEnabled)return roleCapacityText(null,s.roleCapacity)
  const guests=confirmedGuests(s).map(g=>validatedRoles(g.rolePreferences)||[])
  return [
    roleCapacityText(allocation(s),s.roleCapacity),
    roleMixText([hostRoles(s),...guests]),
    ...(topOnlyMode(s.roleCapacity)?[roleMixText(guests,"Guest-only mix (Ruff excluded)")]:[])
  ].join("\n")
}
function roleSummary(s) {
  return {
    confirmed: roleBreakdown([...confirmedGuests(s),{rolePreferences:hostRoles(s)}]),
    ...(s.rolePreferencesEnabled?{capacity:capacityText(s)}:{}),
    waitlisted: roleBreakdown(waitlistedGuests(s))
  }
}
function promoteWaiting(s) {
  const promoted = []
  if (s.partyStatus === "ended" || s.partyStatus === "full") return promoted
  for (const g of waitlistedGuests(s)) {
    if (atCapacity(s)) break
    if(waitsForRole(s,validatedRoles(g.rolePreferences)||[]))continue
    g.waiting = false; g.confirmedAt = new Date().toISOString()
    promoted.push(g.name)
  }
  return promoted
}
// Promotion contact details are owner-only and are never included in visitorState.
function promotionDetails(s,promotedGuests){
  const contacts=new Map(confirmedGuests(s).map(g=>[g.name,g.telegram||""]))
  return {promotedGuests,promotedContacts:promotedGuests.map(name=>({name,telegram:contacts.get(name)||""}))}
}
function cancelGuests(s, guests) {
  const canceledGuests = guests.filter(Boolean).map(g=>({name:g.name,telegram:g.telegram,waiting:Boolean(g.waiting),groupApproved:g.groupRequest?.status === "approved",...(volunteerIds(g).length?{volunteerNames:volunteerNames(s,g)}:{})}))
  if (!canceledGuests.length) return {}
  const removeIds = new Set(guests.filter(Boolean).map(g=>g.id))
  s.guests = s.guests.filter(g=>!removeIds.has(g.id))
  s.metrics.guestCanceled+=canceledGuests.length
  const promotedGuests = promoteWaiting(s)
  return {canceledGuests,...promotionDetails(s,promotedGuests),roleSummary:roleSummary(s)}
}
function addGuest(s, name, telegram = "", groupOptIn = false, receipt = null, publicRequest = false, rolePreferences = [], volunteerPositions = []) {
  if (isHost({name,telegram})) return { attendance: "host" }
  const previous = attendingGuests(s).find(g => guestKey(g.name) === guestKey(name) || (telegram && g.telegram?.toLowerCase() === telegram.toLowerCase()))
  if (previous) return publicRequest || (receipt && previous.receipt !== receipt) ? { error: "An RSVP already exists with that name or Telegram username. Use a unique handle or contact the host if it is yours." } : { attendance: previous.waiting ? "waitlisted" : "confirmed" }
  if (s.guests.length >= 500) return { error: "The guest list is full. Contact the host." }
  const waiting = mustWait(s,rolePreferences)
  s.guests.push({ id:s.nextGuest++, name, telegram, groupOptIn, ...(rolePreferences.length ? {rolePreferences} : {}), ...(volunteerPositions.length ? {volunteerPositions} : {}), ...(receipt ? {receipt} : {}), waiting, checkedIn:false, confirmedAt: waiting ? null : new Date().toISOString() })
  s.metrics[publicRequest?"webCreated":"ownerCreated"]++
  return {attendance: waiting ? "waitlisted" : "confirmed", created:true,...(waiting?{waitReason:atCapacity(s)||s.partyStatus==="full"?"Event capacity":"Role capacity allocation"}:{})}
}
const publicState = s => ({ title:s.title || "Welcome", artworkVersion:s.artworkVersion||null, announcement:s.partyStatus==="ended"?"":s.announcement||"", visits:s.visits, confirmed:confirmedCount(s), checkedIn:confirmedGuests(s).filter(g=>g.checkedIn).length, waitlisted:waitlistedGuests(s).length, location:s.location, address:s.address, room:s.room, roomReleased:s.roomReleased, hostPhone:s.hostPhone||"", arrival:s.arrival||"", rolePreferencesEnabled:s.rolePreferencesEnabled, volunteers:volunteerOptions(s), listed:s.listed, message:s.message, pin:s.pin, schedule:s.schedule ?? null, eventDate:s.eventDate ?? null, timezone:s.timezone, partyStatus:s.partyStatus, rsvpOpen:s.rsvpOpen && s.partyStatus !== "ended", capacity:s.capacity, atCapacity:atCapacity(s), contact:s.contact, expectations:s.expectations })
const summaryState = s => ({...publicState(s),roleCapacitySummary:capacityText(s),metrics:s.metrics,guestCount:attendingGuests(s).length,groupApproved:confirmedGuests(s).filter(g=>g.groupRequest?.status==="approved").length,roleSummary:roleSummary(s)})
// Public web responses expose event information and aggregate attendance only.
// Keep the visit total and any future owner-only metrics behind Telegram authorization.
function visitorState(s) {
  if (s.error) return { error: s.error }
  const { title, artworkVersion, announcement, confirmed, location, address, room, roomReleased, roomAccess, hostPhone, arrival, rolePreferencesEnabled, volunteers, message, pin, schedule, eventDate, timezone, partyStatus, rsvpOpen, atCapacity, contact, expectations, attendance, attendanceRecords, editDetails } = s
  return { title, artworkVersion, announcement, confirmed, location, address, room:roomAccess && roomReleased && partyStatus!=="ended" ? room : "", hostPhone:roomAccess && roomReleased && room && partyStatus!=="ended" && /^\+[1-9]\d{7,14}$/.test(hostPhone||"") ? hostPhone : "", arrival:roomAccess && roomReleased && room && partyStatus!=="ended" && typeof arrival==="string" ? arrival : "", roomReleased:Boolean(roomReleased && room && partyStatus!=="ended"), rolePreferencesEnabled, volunteers:volunteers.enabled?volunteers:{enabled:false,positions:[]}, message, pin, schedule, eventDate, timezone, partyStatus, rsvpOpen, atCapacity:atCapacity || partyStatus === "full", contact, expectations, ...(attendance ? {attendance} : {}), ...(attendanceRecords ? {attendanceRecords} : {}),...(editDetails ? {editDetails} : {}) }
}
const DRAFT_TTL = 15 * 60 * 1000
const ADMIN_TTL = 5 * 60 * 1000
const GUEST_PAGE_SIZE = 8
const fields = ["location", "address", "room", "review"]
const maxFieldLength = { location: 200, address: 350, room: 100 }
const fieldKinds = ["title", "room", "message", "pin", "add", "times", "date", "timezone", "capacity", "contact", "phone", "arrival", "announcement", "expectations", "volunteer_limit", "volunteer_positions", "role_capacity", "clear_waitlist"]
const longField = kind => kind === "message" || kind === "expectations"
const ARRIVAL_LIMIT = 2000
const WELCOME_LIMIT = 16000
const validMonth = value => typeof value === "string" && /^(?:19\d\d|20\d\d|21\d\d)-(?:0[1-9]|1[0-2])$/.test(value)
function validEventDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !validMonth(value.slice(0,7))) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value
}
const displayDate = value => validEventDate(value) ? new Intl.DateTimeFormat("en-US",{dateStyle:"full",timeZone:"UTC"}).format(new Date(`${value}T00:00:00Z`)) : "TBD"
const formatTime = minute => `${Math.floor(minute / 60) % 12 || 12}:${String(minute % 60).padStart(2,"0")} ${minute < 720 ? "AM" : "PM"}`
function parseTime(value) {
  if (typeof value !== "string") return null
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(value.trim())
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2] ?? 0), ap = m[3]?.toLowerCase()
  if (min > 59 || (ap ? h < 1 || h > 12 : h > 23 || m[2] === undefined)) return null
  return (ap ? h % 12 + (ap === "pm" ? 12 : 0) : h) * 60 + min
}
const scheduleLabel = schedule => schedule ? `${formatTime(schedule.start)} – ${schedule.end === null ? (schedule.endTbd ? "TBD" : "Until we finish") : formatTime(schedule.end) + (schedule.end < schedule.start ? " (next day)" : "")} (venue local time)` : "TBD"

// Separate SQLite-backed object: no reads or writes to Ruff Beacon or its KV.
export class EventWelcomeState {
  constructor(ctx) { this.storage = ctx.storage }
  operate(op, data = {}, initialTitle = null, initialRoles = true) {
    return this.storage.transactionSync(() => {
      const kv = this.storage.kv
      if(op.startsWith("registry_"))return registryOperate(kv,op,data)
      // Freeze a deleted identity before external Telegram cleanup. A non-personal
      // tombstone prevents stale in-flight requests from ever recreating its data.
      if(op==="delete_prepare"){
        if(kv.get("deleted"))return {groupChat:null}
        kv.put("deleting",true)
        return {groupChat:kv.get("event")?.groupChat||null}
      }
      if(op==="delete_finish"){
        if(!kv.get("deleting")&&!kv.get("deleted"))return {error:"Deletion was not prepared."}
        for(const [key] of [...kv.list({})])kv.delete(key)
        kv.put("deleted",true);return {deleted:true}
      }
      if(kv.get("deleted")||kv.get("deleting"))return op==="group_request"?{ignore:true}:{error:"Event no longer available.",deleted:true}
      const saved = kv.get("event")
      const stored = saved ?? (initialTitle ? {title:initialTitle,rsvpOpen:false,rolePreferencesEnabled:initialRoles} : {})
      const s = {...empty(), listed:!initialTitle, roomReleased:Boolean(stored.room), ...stored}
      if(isTbd(s.room)){s.room="";s.roomReleased=false}
      s.metrics ||= {baseline:attendingGuests(s).length,webCreated:0,ownerCreated:0,guestCanceled:0,ownerRemoved:0,startedAt:new Date().toISOString()}
      if(op.startsWith("artwork_"))return artworkOperation(kv,s,op,data)
      if (op === "status") return publicState(s)
      if (op === "owner") return s
      if (op === "summary") return summaryState(s)
      if(op==="directory_listing"){if(typeof data.value!=="boolean")return {error:"Invalid setting."};s.listed=data.value;kv.put("event",s);return publicState(s)}
      if(op==="volunteer_enabled"){if(typeof data.value!=="boolean"||(data.value&&!s.volunteerPositions.length))return {error:"Configure volunteer positions before enabling signup."};s.volunteerEnabled=data.value;kv.put("event",s);return publicState(s)}
      if(op==="role_preferences_enabled"){if(typeof data.value!=="boolean")return {error:"Invalid setting."};s.rolePreferencesEnabled=data.value;if(!data.value)kv.delete("roleDraft");const promotedGuests=promoteWaiting(s);kv.put("event",s);return {...publicState(s),...promotionDetails(s,promotedGuests)}}
      if(op==="role_priority_enabled"){
        if(typeof data.value!=="boolean"||!s.rolePreferencesEnabled)return {error:"Enable role preferences first."}
        s.rolePriorityEnabled=data.value;kv.put("event",s);return {enabled:s.rolePriorityEnabled}
      }
      // Owner-only, per-event preference editor. The public action whitelist excludes these operations.
      if(op.startsWith("role_edit_")){
        if(!s.rolePreferencesEnabled||s.partyStatus==="ended")return {error:"Preference editing is unavailable for this event."}
        const targetGuest = target => target==="host" ? null : attendingGuests(s).find(g=>g.id===target)
        const targetRoles = (target,g) => target==="host"?hostRoles(s):validatedRoles(g?.rolePreferences)||[]
        let draft=kv.get("roleDraft")
        if(op==="role_edit_start"){
          const g=targetGuest(data.target)
          if(data.target!=="host"&&!g)return {error:"That guest is no longer registered."}
          const roles=targetRoles(data.target,g)
          draft={token:crypto.randomUUID(),target:data.target,original:roles,roles,name:g?.name||"Ruff (host)",expires:Date.now()+DRAFT_TTL}
          kv.put("roleDraft",draft);return draft
        }
        if(!draft||draft.token!==data.token||draft.expires<=Date.now())return {error:"This preference editor has expired. Open it again."}
        if(op==="role_edit_cancel"){kv.delete("roleDraft");return {canceled:true,target:draft.target}}
        const g=targetGuest(draft.target)
        if(draft.target!=="host"&&!g){kv.delete("roleDraft");return {error:"That guest is no longer registered."}}
        if(op==="role_edit_pick"){
          if(!Number.isInteger(data.index)||!roleOptions[data.index]||typeof data.selected!=="boolean")return {error:"Invalid preference."}
          const role=roleOptions[data.index],picked=new Set(draft.roles)
          if(data.selected)picked.add(role);else picked.delete(role)
          draft.roles=roleOptions.filter(r=>picked.has(r));draft.expires=Date.now()+DRAFT_TTL
          kv.put("roleDraft",draft);return draft
        }
        if(op==="role_edit_clear"){draft.roles=[];draft.expires=Date.now()+DRAFT_TTL;kv.put("roleDraft",draft);return draft}
        if(op==="role_edit_save"){
          if(JSON.stringify(draft.original)!==JSON.stringify(targetRoles(draft.target,g))){kv.delete("roleDraft");return {error:"Preferences changed since you opened this editor. Open it again to avoid overwriting the latest choices."}}
          if(draft.target==="host")s.hostRolePreferences=draft.roles
          else if(draft.roles.length)g.rolePreferences=draft.roles
          else delete g.rolePreferences
          const promotedGuests=promoteWaiting(s);kv.put("event",s);kv.delete("roleDraft")
          return {saved:true,target:draft.target,name:g?.name||"Ruff (host)",roles:draft.roles,roleSummary:roleSummary(s),...publicState(s),...promotionDetails(s,promotedGuests)}
        }
        return {error:"Unknown preference action."}
      }
      if(op==="attendance_link"){const receipts=validatedReceipts(data.receipts);return {hasReceipt:Boolean(receipts?.some(receipt=>receiptGuest(s,receipt)))}}
      if (op === "calendar") return {title:s.title,eventDate:s.eventDate,timezone:s.timezone,schedule:s.schedule,location:s.location,address:s.address,calendarUid:s.calendarUid}
      if (op === "attendance_edit_details" || op === "attendance_edit") {
        const g=receiptGuest(s,data.receipt)
        if(!g || s.partyStatus==="ended")return {error:"This RSVP cannot be edited. Contact the host."}
        if(op==="attendance_edit_details")return {...publicState(s),roomAccess:!g.waiting,editDetails:{name:g.name,telegram:g.telegram||"",rolePreferences:validatedRoles(g.rolePreferences)||[],...(volunteerIds(g).length?{volunteerPositions:volunteerIds(g)}:{})}}
        const name=text(data.name,100),username=text(data.telegram??"",33),roles=s.rolePreferencesEnabled?validatedRoles(data.rolePreferences):validatedRoles(g.rolePreferences)||[]
        if(!name||/[\r\n\t]/.test(name)||username===null||(username&&!/^@?[a-z0-9_]{1,32}$/i.test(username))||roles===null)return {error:"Check the name, Telegram username and preferences."}
        const telegram=username?`@${username.replace(/^@/,"")}`:""
        if(isHost({name,telegram}))return {error:"That name or Telegram handle is reserved for the host."}
        if(attendingGuests(s).some(other=>other.id!==g.id&&(guestKey(other.name)===guestKey(name)||(telegram&&other.telegram?.toLowerCase()===telegram.toLowerCase()))))return {error:"An RSVP already exists with that name or Telegram username."}
        const selection=volunteerSelection(s,data.volunteerPositions,g,g.waiting);if(selection.error)return selection
        const previous={name:g.name,telegram:g.telegram||"",rolePreferences:validatedRoles(g.rolePreferences)||[]}
        const handleChanged=previous.telegram.toLowerCase()!==telegram.toLowerCase()
        if(handleChanged&&g.groupRequest?.status==="processing")return {error:"Your Telegram request is being processed. Try again shortly."}
        const previousGroup=handleChanged?g.groupRequest?.status:null
        const changed=previous.name!==name||previous.telegram!==telegram||JSON.stringify(previous.rolePreferences)!==JSON.stringify(roles)||JSON.stringify(volunteerIds(g))!==JSON.stringify(selection.ids)
        let promotedGuests=[]
        if(changed){
          if(handleChanged){g.groupOptIn=false;delete g.groupRequest}
          g.name=name;g.telegram=telegram;if(roles.length)g.rolePreferences=roles;else delete g.rolePreferences
          if(selection.ids.length)g.volunteerPositions=selection.ids;else delete g.volunteerPositions
          if(JSON.stringify(previous.rolePreferences)!==JSON.stringify(roles))promotedGuests=promoteWaiting(s)
          kv.put("event",s)
        }
        return {...publicState(s),roomAccess:!g.waiting,attendanceRecords:[{name:g.name,attendance:g.waiting?"waitlisted":"confirmed",...groupGuestStatus(s,g),...(volunteerIds(g).length?{volunteerNames:volunteerNames(s,g)}:{})}],...(changed?{editedGuest:{name,telegram,rolePreferences:roles,volunteerNames:volunteerNames(s,g),previous,previousGroup},roleSummary:roleSummary(s),...promotionDetails(s,promotedGuests)}:{})}
      }
      if (op === "group_picker_start") {
        if (s.groupChat) return {error:"An event group is already connected."}
        const requestId=crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff
        kv.put("groupPicker",{requestId,expires:Date.now()+DRAFT_TTL})
        return {requestId}
      }
      if (op === "group_picker_claim") {
        const picker=kv.get("groupPicker")
        if (s.groupChat || !picker || picker.expires<=Date.now() || picker.requestId!==data.requestId || !Number.isSafeInteger(data.chatId) || data.chatId>=0) return {error:"Group selection expired or is invalid. Tap Connect Telegram group and select it again."}
        kv.delete("groupPicker")
        return {chatId:data.chatId}
      }
      if (op === "attendance_group_opt_in") {
        const g=receiptGuest(s,data.receipt)
        if (!g || g.waiting || !g.telegram || !s.groupChat || s.partyStatus === "ended") return {error:"A confirmed RSVP with a Telegram username is required to join the event group."}
        if (!g.groupOptIn) { g.groupOptIn=true; kv.put("event",s) }
        return {...publicState(s),roomAccess:true,attendanceRecords:[{name:g.name,attendance:"confirmed",...groupGuestStatus(s,g),...(volunteerIds(g).length?{volunteerNames:volunteerNames(s,g)}:{})}]}
      }
      if (op === "group_configure") {
        if (!Number.isSafeInteger(data.chatId) || data.chatId >= 0 || !validGroupInvite(data.invite)) return {error:"Invalid Telegram group."}
        if (s.groupChat) return {error:"A group is already connected. Archive this event before connecting another group."}
        s.groupChat={chatId:data.chatId,invite:data.invite}; kv.put("event",s); return {configured:true}
      }
      if (op === "group_request") {
        if (!s.groupChat || s.groupChat.chatId !== data.chatId || s.groupChat.invite !== data.invite) return {ignore:true}
        if (!Number.isSafeInteger(data.userId) || data.userId <= 0 || typeof data.username !== "string") return {decline:true}
        const g = confirmedGuests(s).find(g=>eligibleForGroup(s,g) && g.telegram.toLowerCase() === `@${data.username.toLowerCase()}`)
        if (!g) return {decline:true}
        if (g.groupRequest) return g.groupRequest.userId === data.userId && ["pending","processing","approved"].includes(g.groupRequest.status) ? {ignore:true} : {decline:true}
        g.groupRequest={userId:data.userId,token:crypto.randomUUID(),status:"pending"}; kv.put("event",s)
        return {token:g.groupRequest.token,name:g.name,telegram:g.telegram,number:numberedRoster(s).indexOf(g)+1}
      }
      if (op === "group_decision_start") {
        const g = attendingGuests(s).find(g=>g.groupRequest?.token === data.token)
        if (!s.groupChat || !eligibleForGroup(s,g) || g.groupRequest.status !== "pending" || typeof data.approve !== "boolean") return {error:"This group request is no longer pending or the RSVP is no longer eligible."}
        g.groupRequest.status="processing"; kv.put("event",s)
        return {chatId:s.groupChat.chatId,userId:g.groupRequest.userId,name:g.name}
      }
      if (op === "group_decision_finish") {
        const g = attendingGuests(s).find(g=>g.groupRequest?.token === data.token)
        if (!g || g.groupRequest.status !== "processing") return {error:"RSVP changed while processing the request. Review membership in Telegram."}
        g.groupRequest.status=data.success ? (data.approve ? "approved" : "denied") : "pending"
        if (data.success) g.groupRequest.decidedAt=new Date().toISOString()
        kv.put("event",s); return {saved:true}
      }
      if (op === "attendance_status") {
        const g = receiptGuest(s,data.receipt)
        return {...publicState(s), roomAccess:Boolean(g&&!g.waiting),attendance:g ? (g.waiting ? "waitlisted" : "confirmed") : "none"}
      }
      if (op === "attendance_cancel") {
        const g = receiptGuest(s,data.receipt)
        if (!g) return {...publicState(s),attendance:"none"}
        const cancellation = cancelGuests(s,[g]); kv.put("event",s)
        return {...publicState(s),attendance:"none",...cancellation}
      }
      if (op === "attendance_group_status" || op === "attendance_group_cancel") {
        const receipts = validatedReceipts(data.receipts)
        if (!receipts) return {error:"Invalid RSVP group."}
        const guests = receipts.map(receipt=>receiptGuest(s,receipt))
        if (op === "attendance_group_cancel") {
          const crewReceipts = data.crewReceipts === undefined ? null : validatedReceipts(data.crewReceipts)
          if (data.crewReceipts !== undefined && (!crewReceipts || !receipts.every(receipt=>crewReceipts.includes(receipt)))) return {error:"Invalid RSVP crew."}
          // The crew is the set of active registrations whose secret receipts the browser supplied.
          // Capture their original crew positions, then verify remaining statuses after promotion.
          const crewBefore = crewReceipts?.map(receipt=>receiptGuest(s,receipt)).filter(Boolean) ?? []
          const cancellation = cancelGuests(s,guests)
          if (cancellation.canceledGuests && crewReceipts) {
            const crew = crewBefore.map((guest,index)=>({guest,number:index+1}))
            const remaining = crew.flatMap(({guest,number})=>{
              const current = receiptGuest(s,guest.receipt)
              return current ? [{number,name:current.name,waiting:Boolean(current.waiting)}] : []
            })
            const numbers = new Map(crew.map(({guest,number})=>[guest.name,number]))
            for (const guest of cancellation.canceledGuests) guest.crewNumber = numbers.get(guest.name)
            cancellation.crewStatus = {before:crew.length,remaining}
          }
          if (cancellation.canceledGuests) kv.put("event",s)
          return {...publicState(s),attendanceRecords:receipts.map(()=>({attendance:"none"})),...cancellation}
        }
        // Possession of a receipt authorizes only that guest's name and status, not contact or role preferences.
        return {...publicState(s),roomAccess:guests.some(g=>g&&!g.waiting),attendanceRecords:guests.map(g=>g ? {name:g.name,attendance:g.waiting?"waitlisted":"confirmed",...groupGuestStatus(s,g),...(volunteerIds(g).length?{volunteerNames:volunteerNames(s,g)}:{})} : {attendance:"none"})}
      }
      if (op === "party_status") {
        if (!Object.hasOwn(partyStatuses,data.value)) return {error:"Unknown party status."}
        s.partyStatus = data.value
        if (data.value === "ended") { s.rsvpOpen = false; s.roomReleased = false; s.announcement="" }
        const promotedGuests=data.value!=="ended"?promoteWaiting(s):[]
        kv.put("event",s); return {...publicState(s),...promotionDetails(s,promotedGuests)}
      }
      if (op === "rsvp_open") {
        if (typeof data.value !== "boolean" || (data.value && s.partyStatus === "ended")) return {error:"Change the party status before reopening RSVPs."}
        s.rsvpOpen = data.value; kv.put("event",s); return publicState(s)
      }
      if (op === "room_release") {
        if (typeof data.value !== "boolean" || (data.value && (!s.room || s.partyStatus === "ended"))) return {error:"Set a room number and make sure the party is not ended first."}
        s.roomReleased = data.value; kv.put("event",s); return publicState(s)
      }
      if (op === "check_in") {
        const g = confirmedGuests(s).find(g=>g.id === data.id)
        if (!g || typeof data.value !== "boolean") return {error:"Confirmed guest not found."}
        g.checkedIn = data.value; kv.put("event",s); return publicState(s)
      }
      if (op === "archives") return [...kv.list({prefix:"archive:",reverse:true,limit:20})].map(([,record])=>record)
      if (op.startsWith("field_")) {
        let draft = kv.get("fieldDraft")
        if (draft && draft.expires <= Date.now()) { draft = null; kv.put("fieldDraft", null) }
        if (op === "field_start") {
          if (!fieldKinds.includes(data.kind)) return { error: "Unknown event edit." }
          if(data.kind==="clear_waitlist"&&(s.partyStatus==="ended"||!waitlistedGuests(s).length))return {error:s.partyStatus==="ended"?"This event has ended. Reopen the event before promoting guests.":"The waitlist is empty."}
          draft = { kind: data.kind, phase: data.kind === "times" ? "start" : "input", token: crypto.randomUUID(), expires: Date.now() + DRAFT_TTL }
          if (data.kind === "date") draft.month = s.eventDate?.slice(0,7) || new Date().toISOString().slice(0,7)
          if (data.kind === "title") draft.current = s.title || "Welcome"
          if (data.kind === "timezone") draft.current = s.timezone
          if(data.kind==="phone")draft.current=s.hostPhone||""
          if(data.kind==="arrival"||data.kind==="announcement")draft.current=s[data.kind]||""
          if(data.kind==="clear_waitlist"){
            draft.waitlisted=waitlistedGuests(s).length
            if(s.rolePreferencesEnabled)draft.phase="order"
            else {draft.waitlistOrder="fifo";draft.priority=promotionOrderLabel("fifo")}
          }
          if(data.kind==="role_capacity")draft.current=s.roleCapacity
          if(data.kind==="volunteer_limit")draft.current=s.volunteerLimit
          if(data.kind==="volunteer_positions")draft.current=s.volunteerPositions
          if (longField(data.kind)) draft.parts = []
          kv.put("locationDraft", null); kv.put("fieldDraft", draft); return draft
        }
        if (!draft) return null
        if (data.token && draft.token !== data.token) return { error: "That edit is no longer active. Open /event again." }
        if (data.phase && draft.phase !== data.phase) return { error: "That step is no longer active. Follow the latest prompt." }
        if (op === "field_cancel") { kv.put("fieldDraft", null); return { canceled: true } }
        if (op === "field_get") return draft
        if(op==="field_waitlist_order"){
          if(draft.kind!=="clear_waitlist"||draft.phase!=="order"||data.token!==draft.token||!["role","fifo"].includes(data.order))return {error:"Waitlist promotion expired. Open Clear waitlist again."}
          if(s.partyStatus==="ended"||(data.order==="role"&&!s.rolePreferencesEnabled)){kv.put("fieldDraft",null);return {error:"Event settings changed. Open Clear waitlist again."}}
          draft.waitlistOrder=data.order;draft.priority=promotionOrderLabel(data.order);draft.waitlisted=waitlistedGuests(s).length;draft.phase="input";draft.expires=Date.now()+DRAFT_TTL
          kv.put("fieldDraft",draft);return draft
        }
        if (op === "field_month") {
          if (draft.kind !== "date" || draft.phase !== "input" || !validMonth(data.month)) return { error: "Invalid calendar month." }
          draft.month = data.month; draft.expires = Date.now() + DRAFT_TTL; kv.put("fieldDraft",draft); return draft
        }
        if (op === "field_resume_message") {
          if (!longField(draft.kind) || draft.phase !== "review") return { error: "That text edit has changed." }
          draft.phase = "input"; draft.token = crypto.randomUUID(); draft.expires = Date.now() + DRAFT_TTL; kv.put("fieldDraft",draft); return draft
        }
        if (op === "field_review_message" || op === "field_clear_message" || op === "field_undo_message") {
          if (!longField(draft.kind) || draft.phase !== "input") return { error: "That text edit has changed." }
          if (op === "field_undo_message") draft.parts.pop()
          else if (op === "field_clear_message") { draft.parts = []; draft.value = ""; draft.phase = "review" }
          else {
            if (!draft.parts.length) return { ...draft,error:"Send your welcome message first, or use Clear welcome text." }
            draft.value = draft.parts.join("\n\n"); draft.phase = "review"
          }
          draft.expires = Date.now() + DRAFT_TTL; kv.put("fieldDraft",draft); return draft
        }
        if (op === "field_enter") {
          if (draft.phase === "review") return draft
          const raw = data.value
          let value
          if (draft.kind === "times") {
            const until = draft.phase === "end" && (raw === "until" || /^(until we finish|-)$/i.test(String(raw).trim()))
            const tbd = isTbd(raw) && !until
            value = typeof data.minute === "number" && Number.isInteger(data.minute) && data.minute >= 0 && data.minute < 1440 ? data.minute : parseTime(raw)
            if (value === null && !until && !tbd) return { ...draft, error: "Enter a time like 8:30 PM or 20:30, or choose TBD." }
            if (draft.phase === "start") {
              if(tbd){draft.value=null;draft.phase="review"}
              else {draft.start=value;draft.phase="end"}
            } else {
              if (value === draft.start && !until && !tbd) return { ...draft, error: "End time must differ from start time, or choose Until we finish or TBD." }
              draft.value = { start: draft.start, end: until || tbd ? null : value, ...(tbd ? {endTbd:true} : {}) }; draft.phase = "review"
            }
          } else if (draft.kind === "date") {
            if (!isTbd(raw) && !validEventDate(raw)) return { ...draft,error:"Enter a valid date in YYYY-MM-DD format, or choose TBD." }
            draft.value = isTbd(raw) ? null : raw; draft.phase = "review"
          } else if (draft.kind === "timezone") {
            const value=String(raw??"").trim()
            if(!validTimeZone(value))return {...draft,error:"Enter an IANA time zone such as America/New_York or Europe/London."}
            draft.value=value;draft.phase="review"
          } else if (longField(draft.kind)) {
            const part = multilineText(raw, WELCOME_LIMIT)
            if (part?.trim() === "-") { draft.parts = []; draft.value = ""; draft.phase = "review" }
            else {
              if (!part?.trim() || [...draft.parts,part].join("\n\n").length > WELCOME_LIMIT) return { ...draft,error:`Welcome text cannot exceed ${WELCOME_LIMIT.toLocaleString("en-US")} characters.` }
              draft.parts.push(part)
            }
          } else if (draft.kind === "clear_waitlist") {
            if(draft.phase==="order")return {...draft,error:"Choose the promotion order first."}
            if(s.partyStatus==="ended"||!["role","fifo"].includes(draft.waitlistOrder)||(draft.waitlistOrder==="role"&&!s.rolePreferencesEnabled)){kv.put("fieldDraft",null);return {error:"Event settings changed. Open Clear waitlist again."}}
            const waiting=waitlistedGuests(s,draft.waitlistOrder==="role"),rawCount=String(raw??"").trim(),count=/^all$/i.test(rawCount)?waiting.length:/^\d+$/.test(rawCount)?Number(rawCount):0
            draft.waitlisted=waiting.length
            if(!Number.isSafeInteger(count)||count<1||count>waiting.length){kv.put("fieldDraft",draft);return {...draft,error:waiting.length?`Enter a whole number from 1 to ${waiting.length}, or All.`:"The waitlist is now empty."}}
            const selected=waiting.slice(0,count)
            draft.value=count;draft.waitlistIds=selected.map(g=>g.id);draft.waitlistNames=selected.slice(0,12).map(g=>g.name)
            draft.phase="review"
          } else if (draft.kind === "role_capacity") {
            const parsed=parseRoleCapacity(raw)
            if(parsed.error)return {...draft,error:parsed.error}
            if(parsed.value&&(!s.rolePreferencesEnabled||s.capacity===null))return {...draft,error:"Enable sexual position preferences and set event capacity first."}
            draft.value=parsed.value;draft.phase="review"
          } else if (draft.kind === "volunteer_limit" || draft.kind === "volunteer_positions") {
            if(draft.kind==="volunteer_limit"){
              const v=String(raw??"").trim()
              if(v!=="-"&&(!/^\d+$/.test(v)||Number(v)<1||Number(v)>500))return {...draft,error:"Enter 1–500, or - to use the sum of position limits."}
              draft.value=v==="-"?null:Number(v)
            }else{
              const parsed=parsePositions(raw);if(parsed.error)return {...draft,error:parsed.error};draft.value=parsed.positions
            }
            const error=validateVolunteerConfig(s,draft.kind==="volunteer_positions"?draft.value:s.volunteerPositions,draft.kind==="volunteer_limit"?draft.value:s.volunteerLimit)
            if(error)return {...draft,error}
            draft.phase="review"
          } else if (draft.kind === "capacity") {
            const value = String(raw??"").trim()
            if (value === "-") draft.value = null
            else if (!/^\d+$/.test(value) || Number(value)<confirmedCount(s) || Number(value)>501) return {...draft,error:`Enter a maximum of ${confirmedCount(s)}–501 attendees (including Ruff), or - for no limit.`}
            else draft.value = Number(value)
            draft.phase = "review"
          } else if (draft.kind === "title") {
            const value = text(raw,100)
            if (!value || /[\r\n\t]/.test(value)) return {...draft,error:"Enter a one-line event title of at most 100 characters, or - to restore Welcome."}
            draft.value = value === "-" ? "" : value; draft.phase = "review"
          } else if(draft.kind==="arrival"||draft.kind==="announcement"){
            const note=multilineText(raw,ARRIVAL_LIMIT)
            if(!note?.trim())return {...draft,error:`Enter text (up to ${ARRIVAL_LIMIT} characters), or - to clear it.`}
            draft.value=note.trim()==="-"?"":note;draft.phase="review"
          } else if(draft.kind==="phone"){
            const phone=normalizeHostPhone(raw)
            if(phone===null)return {...draft,error:"Enter a 10-digit US number or a number with +country code, or - to remove it."}
            draft.value=phone;draft.phase="review"
          } else if (draft.kind === "contact") {
            const value = String(raw??"").trim()
            if (value !== "-" && !/^@?[a-z0-9_]{1,32}$/i.test(value)) return {...draft,error:"Enter a Telegram username (e.g. @YourUsername) or - to hide it."}
            draft.value = value === "-" ? "" : `@${value.replace(/^@/,"")}`; draft.phase = "review"
          } else {
            if (draft.kind === "pin") {
              const parts = String(raw ?? "").trim().split(/[\s,]+/)
              value = parts.length === 2 && parts.every(Boolean) ? { lat: Number(parts[0]), lon: Number(parts[1]) } : null
              if (!validPin(value)) return { ...draft, error: "Enter latitude and longitude, e.g. 33.76 -84.39." }
            } else {
              value = draft.kind === "room" ? roomText(raw) : text(raw, 100)
              if (value === null || (draft.kind === "add" && (!value || value === "-" || /[\r\n\t]/.test(value)))) return { ...draft, error: "Enter a valid value within the displayed limit." }
              if (value === "-" && draft.kind !== "add") value = ""
            }
            draft.value = value; draft.phase = "review"
          }
          draft.expires = Date.now() + DRAFT_TTL; kv.put("fieldDraft", draft); return draft
        }
        if (op === "field_save") {
          if (draft.phase !== "review" || data.token !== draft.token) return { error: "Review the edit before saving." }
          let attendance,promotedGuests=[]
          if (draft.kind === "add") {
            const result = addGuest(s,draft.value); if(result.error) return result; attendance = result.attendance
          } else if(draft.kind==="clear_waitlist"){
            // A manual promotion overrides both capacity limits only for this batch.
            // Re-check the exact head of the queue in the same transaction as the promotion.
            const selected=waitlistedGuests(s,draft.waitlistOrder==="role").slice(0,draft.value)
            if(s.partyStatus==="ended"||!["role","fifo"].includes(draft.waitlistOrder)||(draft.waitlistOrder==="role"&&!s.rolePreferencesEnabled)||JSON.stringify(selected.map(g=>g.id))!==JSON.stringify(draft.waitlistIds)){
              kv.put("fieldDraft",null);return {error:"The event or waitlist has changed. Open Clear waitlist again to review the current queue."}
            }
            const now=new Date().toISOString()
            for(const g of selected){g.waiting=false;g.confirmedAt=now;promotedGuests.push(g.name)}
          } else if (draft.kind === "role_capacity") {
            if(draft.value&&(!s.rolePreferencesEnabled||s.capacity===null))return {error:"Enable role preferences and set event capacity first."}
            s.roleCapacity=draft.value;promotedGuests=promoteWaiting(s)
          } else if (draft.kind === "volunteer_limit" || draft.kind === "volunteer_positions") {
            const positions=draft.kind==="volunteer_positions"?draft.value:s.volunteerPositions,limit=draft.kind==="volunteer_limit"?draft.value:s.volunteerLimit
            const error=validateVolunteerConfig(s,positions,limit);if(error)return {error}
            s.volunteerPositions=positions;s.volunteerLimit=limit
            if(!positions.length)s.volunteerEnabled=false
          } else if (draft.kind === "capacity") {
            if (draft.value !== null && draft.value < confirmedCount(s)) return {error:"The guest count has changed. Choose a larger limit."}
            s.capacity = draft.value; promotedGuests=promoteWaiting(s)
          } else if(draft.kind==="phone"){
            // A new or changed private number needs an explicit release; removing it
            // must not take a previously published room away from confirmed guests.
            if(draft.value&&s.hostPhone!==draft.value)s.roomReleased=false
            s.hostPhone=draft.value
          } else if (draft.kind === "times") s.schedule = draft.value
          else if (draft.kind === "date") s.eventDate = draft.value
          else { if (draft.kind === "room" && s.room !== draft.value) s.roomReleased = false; s[draft.kind] = draft.value }
          kv.put("event", s); kv.put("fieldDraft", null)
          return { saved: draft.kind, attendance, ...promotionDetails(s,promotedGuests), ...(draft.kind==="clear_waitlist"?{promotionOrder:draft.waitlistOrder}:{}), ...publicState(s) }
        }
        return { error: "Unknown edit operation." }
      }
      if (op === "admin_prompt") {
        if (!["remove", "clear_guests", "clear_visits", "clear_location", "clear_times", "archive"].includes(data.kind)) return { error: "Unknown event action." }
        const guest = data.kind === "remove" ? attendingGuests(s).find(g => g.id === data.id) : null
        if (data.kind === "remove" && !guest) return { error: "Guest not found." }
        const action = { kind: data.kind, id: guest?.id, token: crypto.randomUUID(), expires: Date.now() + ADMIN_TTL, guestCount: attendingGuests(s).length, nextGuest: s.nextGuest, visits: s.visits, locationSnapshot: JSON.stringify([s.location,s.address,s.room,s.pin,s.arrival]), scheduleSnapshot: JSON.stringify(s.schedule ?? null) }
        kv.put("adminAction", action)
        return { ...action, name: guest?.name, number: guest ? numberedRoster(s).findIndex(g=>g.id===guest.id)+1 : null }
      }
      if (op === "admin_confirm" || op === "admin_cancel") {
        const action = kv.get("adminAction")
        if (!action || action.token !== data.token || action.expires <= Date.now()) return { error: "That confirmation has expired or was already used. Open /event again." }
        kv.put("adminAction", null)
        if (op === "admin_cancel") return { canceled: true }
        let promotedGuests=[]
        if (action.kind === "remove") {
          const guest = attendingGuests(s).find(g => g.id === action.id)
          if (!guest) return { error: "That guest has already been removed." }
          s.guests = s.guests.filter(g => g.id !== action.id)
          s.metrics.ownerRemoved++
          promotedGuests=promoteWaiting(s)
        } else if (action.kind === "clear_guests") {
          if (s.nextGuest !== action.nextGuest || attendingGuests(s).length !== action.guestCount) return { error: "The guest list has changed. Review it and request a new confirmation." }
          s.metrics.ownerRemoved+=attendingGuests(s).length
          s.guests = []
          // Keep IDs monotonic: old remove buttons must never target a future guest.
        } else if (action.kind === "clear_visits") {
          // Delete only event visit receipts, including any created before this update.
          for (const [key] of [...kv.list({ prefix: "visit:" })]) kv.delete(key)
          s.visits = 0
        } else if (action.kind === "clear_location") {
          if (action.locationSnapshot !== JSON.stringify([s.location,s.address,s.room,s.pin,s.arrival])) return { error: "Location details changed. Request a new confirmation." }
          Object.assign(s, {location:"",address:"",room:"",pin:null,arrival:"",roomReleased:false}); kv.put("locationDraft", null); kv.put("fieldDraft", null)
        } else if (action.kind === "clear_times") {
          if (action.scheduleSnapshot !== JSON.stringify(s.schedule ?? null)) return { error: "Event times changed. Request a new confirmation." }
          s.schedule = null; kv.put("fieldDraft", null)
        } else if (action.kind === "archive") {
          const stats = summaryState(s), archivedAt = new Date().toISOString()
          kv.put(`archive:${archivedAt}:${crypto.randomUUID()}`, {archivedAt,title:stats.title,eventDate:s.eventDate,location:s.location,schedule:s.schedule,timezone:s.timezone,visits:s.visits,confirmed:stats.confirmed,waitlisted:stats.waitlisted,checkedIn:stats.checkedIn,guestCount:stats.guestCount,groupApproved:stats.groupApproved,metrics:stats.metrics})
          for (const [key] of [...kv.list({prefix:"visit:"})]) kv.delete(key)
          kv.put("locationDraft",null); kv.put("fieldDraft",null); kv.delete("groupPicker"); kv.delete("roleDraft"); kv.delete("artwork"); kv.delete("artworkDraft")
          Object.assign(s,empty(),{nextGuest:s.nextGuest,rsvpOpen:false,calendarUid:crypto.randomUUID()})
        } else return { error: "Unknown event action." }
        kv.put("event", s)
        return { completed: action.kind, ...publicState(s),...promotionDetails(s,promotedGuests) }
      }
      if (op.startsWith("draft_")) {
        let draft = kv.get("locationDraft")
        if (draft && draft.expires <= Date.now()) { draft = null; kv.put("locationDraft", null) }
        if (op === "draft_start") {
          draft = { token: crypto.randomUUID(), step: "location", values: { location: s.location, address: s.address, room: s.room }, expires: Date.now() + DRAFT_TTL }
          kv.put("fieldDraft", null); kv.put("locationDraft", draft); return draft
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
          const value = data.kind === "keep" ? draft.values[field] : data.kind === "skip" ? (field === "room" ? "" : null) : field === "room" ? roomText(data.value) : text(data.value, maxFieldLength[field])
          if (value === null || value === undefined || (field !== "room" && !value)) return { ...draft, error: `Enter a valid ${field === "location" ? "hotel or venue name" : field === "address" ? "hotel address" : "room number"}.` }
          draft.values[field] = value
          draft.step = fields[fields.indexOf(field) + 1]
          draft.expires = Date.now() + DRAFT_TTL
          kv.put("locationDraft", draft); return draft
        }
        if (op === "draft_publish") {
          if (draft.step !== "review" || data.token !== draft.token) return { error: "That setup is not ready to publish." }
          if (["room","location","address"].some(k=>s[k]!==draft.values[k])) s.roomReleased = false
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
        if (data.receipt !== undefined && !validReceipt(data.receipt)) return {error:"Invalid RSVP receipt."}
        const receipt = data.receipt?.toLowerCase() ?? null
        const existing = receiptGuest(s,receipt)
        if (existing) return {...publicState(s),roomAccess:!existing.waiting,attendance:existing.waiting ? "waitlisted" : "confirmed"}
        if (data.public && (!s.rsvpOpen || s.partyStatus === "ended")) return {error:"RSVPs are closed."}
        const name = text(data.name, 100)
        if (!name || /[\r\n\t]/.test(name)) return { error: "Enter your name or unique pup/Telegram handle." }
        const username = text(data.telegram ?? "", 33)
        if (username === null || (username && !/^@?[a-z0-9_]{1,32}$/i.test(username))) return { error: "Enter a Telegram username, such as @YourUsername, or leave it blank." }
        if (data.groupOptIn !== undefined && typeof data.groupOptIn !== "boolean") return { error: "Invalid attendee group preference." }
        const rolePreferences = s.rolePreferencesEnabled ? validatedRoles(data.rolePreferences) : []
        if (rolePreferences === null) return { error: "Invalid optional role preferences." }
        const telegram = username ? `@${username.replace(/^@/, "")}` : ""
        const groupOptIn = data.groupOptIn === true
        if (groupOptIn && !telegram) return { error: "Provide a Telegram username to request a group invitation." }
        const selection=volunteerSelection(s,data.volunteerPositions,null,mustWait(s,rolePreferences));if(selection.error)return selection
        const result = addGuest(s,name,telegram,groupOptIn,receipt,data.public,rolePreferences,selection.ids)
        if (result.error) return result
        kv.put("event",s)
        return {...publicState(s),roomAccess:Boolean(receipt&&result.attendance==="confirmed"),...result,...(data.public && result.created ? {newGuest:{name,telegram,groupOptIn,rolePreferences,volunteerNames:volunteerNames(s,{volunteerPositions:selection.ids})},roleSummary:roleSummary(s)} : {})}
      } else if (op === "location") {
        const location = text(data.location, 200), address = text(data.address, 350), room = roomText(data.room)
        if (location === null || address === null || room === null) return { error: "Invalid location details." }
        if (s.location!==location || s.address!==address || s.room!==room) s.roomReleased=false
        Object.assign(s, { location, address, room, pin: validPin(data.pin) ? data.pin : null })
        kv.put("locationDraft", null); kv.put("fieldDraft", null)
      } else if (op === "room" || op === "message") {
        const value = op === "room" ? roomText(data.value) : multilineText(data.value, WELCOME_LIMIT)
        if (value === null) return { error: "Invalid text or too long." }
        if (op === "room" && s.room!==value) s.roomReleased=false
        s[op] = value
        kv.put("fieldDraft", null)
        if (op === "room") kv.put("locationDraft", null)
      } else if (op === "pin") {
        if (!validPin(data)) return { error: "Invalid map coordinates." }
        s.pin = { lat: data.lat, lon: data.lon }
        kv.put("locationDraft", null); kv.put("fieldDraft", null)
      } else if (op === "remove") {
        if (!s.guests.some(g => g.id === data.id)) return { error: "Guest not found." }
        s.guests = s.guests.filter(g => g.id !== data.id)
        const promotedGuests=promoteWaiting(s);kv.put("event",s);return {...publicState(s),...promotionDetails(s,promotedGuests)}
      } else return { error: "Unknown operation." }
      kv.put("event", s)
      return publicState(s)
    })
  }
  async fetch(request) {
    const { op, data, initialTitle, initialRoles } = await request.json()
    return Response.json(this.operate(op, data, initialTitle, initialRoles))
  }
}

export async function eventCall(env, op, data) {
  const stub = env.EVENT_WELCOME.get(env.EVENT_WELCOME.idFromName(eventIdentity(env)))
  const response = await stub.fetch("https://event.internal/", { method: "POST", body: JSON.stringify({ op, data, initialTitle:env.PARTY_EVENT?.id!=="1"?env.PARTY_EVENT?.title:null,initialRoles:env.PARTY_EVENT?.rolePreferencesEnabled!==false }) })
  if (!response.ok) throw new Error("Event unavailable")
  return response.json()
}

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer" }
const json = (data, status = 200) => Response.json(data, { status, headers })
async function notifyNewRsvp(env,result) {
  const credentials = partyCredentials(env)
  if (!credentials || !result.newGuest) return
  const guest = result.newGuest
  const message = [
    result.attendance === "waitlisted" ? "🐾 Ruff Events — New waitlist RSVP" : "🐾 Ruff Events — New confirmed RSVP",
    "",
    ...(result.title && result.title !== "Welcome" ? [`Event: ${result.title}`] : []),
    `Guest: ${guest.name}`,
    ...(result.waitReason?[`Waitlist reason: ${result.waitReason}`]:[]),
    `Telegram: ${guest.telegram || "Not provided"}`,
    `Telegram group chat invite requested: ${guest.groupOptIn ? "Yes" : "No"}`,
    ...(result.rolePreferencesEnabled?[`Role preferences: ${validatedRoles(guest.rolePreferences)?.join(", ") || "Not provided"}`]:[]),
    ...(result.volunteers.positions.length?[`Volunteer positions: ${guest.volunteerNames.join(", ")||"None"}`,volunteerSummary(result.volunteers)]:[]),
    "",
    `Confirmed attendees (including Ruff): ${result.confirmed}`,
    `Waitlisted: ${result.waitlisted}`,
    ...(result.rolePreferencesEnabled && result.roleSummary ? [
      "",
      `📊 Confirmed attendee preference totals (${result.confirmed} attendees, including Ruff)`,
      result.roleSummary.confirmed,
      ...(result.roleSummary.capacity?["",result.roleSummary.capacity]:[]),
      ...(result.waitlisted ? ["",`Waitlist preference totals (${result.waitlisted})`,result.roleSummary.waitlisted] : [])
    ] : [])
  ].join("\n")
  try {
    await createTelegram(credentials).sendMessage(credentials.TELEGRAM_ALLOWED_CHAT_ID,message,
      scopeKeyboard(env,{inline_keyboard:[[{text:"👥 Manage guests",callback_data:"ew:guests:0"},{text:"🏠 Event menu",callback_data:"ew:menu"}]]}),
      undefined,{link_preview_options:{is_disabled:true}})
  } catch {
    // An unavailable Telegram API must never undo a saved RSVP or expose secrets.
    console.warn("Ruff Events RSVP notification failed")
  }
}

const promotionContacts=result=>result.promotedContacts||[]
const promotionContactLine=g=>`${g.name} (${g.telegram||"Telegram not provided"}) - Confirmed`
function promotionContactRows(guests){
  return guests.flatMap(g=>{
    const username=typeof g.telegram==="string"&&/^@?[A-Za-z0-9_]{1,32}$/.test(g.telegram)?g.telegram.replace(/^@/,""):null
    return username?[[{text:`💬 Message @${username}`,url:`https://t.me/${username}`}]]:[]
  })
}
const promotionSummaryLines=result=>promotionContacts(result).length<=10?promotionContacts(result).map(promotionContactLine):[`${promotionContacts(result).length} guests confirmed; see the separate promotion report for contact buttons.`]
async function sendPromotionReport(send,chatId,result){
  const guests=promotionContacts(result)
  if(!guests.length)return
  const heading=[`✅ Promoted ${guests.length} from the waitlist.`,result.title?`Event: ${result.title}`:"",`Confirmed attendees (including Ruff): ${result.confirmed}`,`Remaining waitlist: ${result.waitlisted}`,...(result.promotionOrder?[`Capacity: ${result.capacity??"No limit"} (unchanged)`,`Order: ${promotionOrderLabel(result.promotionOrder)}`]:[])].filter(Boolean).join("\n")
  for(let i=0;i<guests.length;i+=10){
    const batch=guests.slice(i,i+10)
    await send(chatId,`${heading}${guests.length>10?`\nGuests ${i+1}-${i+batch.length} of ${guests.length}`:""}\n\n${batch.map(promotionContactLine).join("\n")}\n\nUse the Message buttons to notify guests who provided Telegram handles. Guests without a handle should check the event page.`,{inline_keyboard:[...promotionContactRows(batch),[{text:"👥 Manage guests",callback_data:"ew:guests:0"},{text:"🏠 Event menu",callback_data:"ew:menu"}],[{text:"📋 Event Day",callback_data:"ew:day"}],...(result.promotionOrder&&result.waitlisted?[ [{text:"✅ Clear waitlist",callback_data:"ew:field:clear_waitlist"}] ]:[])]})
  }
}
async function notifyCancellation(env,result) {
  const credentials = partyCredentials(env)
  if (!credentials || !result.canceledGuests?.length) return
  const count = result.canceledGuests.length
  const heading = count === 1 ? "❌ Ruff Events - RSVP canceled" : `❌ Ruff Events - ${count} RSVPs canceled`
  const lines = [
    ...(result.title && result.title !== "Welcome" ? [`Event: ${result.title}`,""] : []),
    ...result.canceledGuests.map(g=>`${g.crewNumber && result.crewStatus?.before > 1 ? `Crew guest #${g.crewNumber}: ` : ""}${g.name}${g.telegram ? ` (${g.telegram})` : ""} - Cancelled (previously ${g.waiting ? "waitlisted" : "confirmed"})${g.groupApproved ? " — group access approved previously; review membership manually" : ""}`),
    ...result.canceledGuests.filter(g=>g.volunteerNames?.length).map(g=>g.name+": volunteer slots released ("+g.volunteerNames.join(", ")+")"),
    ...(result.crewStatus ? [
      "",
      result.crewStatus.remaining.length ? `👥 Partial crew cancellation - ${result.crewStatus.remaining.length} of ${result.crewStatus.before} RSVPs remain` : result.crewStatus.before > 1 ? "❌ Full crew cancellation - no guests from this crew are still RSVPed." : "No RSVPs remain in this browser.",
      ...result.crewStatus.remaining.map(g=>`Crew guest #${g.number}: ${g.name} - ${g.waiting ? "Still waitlisted" : "Still coming (confirmed)"}`)
    ] : []),
    ...(result.volunteers.positions.length?["",volunteerSummary(result.volunteers)]:[]),
    ...(result.promotedGuests?.length ? ["","⬆️ Promoted from waitlist:",...promotionSummaryLines(result)] : []),
    "",
    `Confirmed attendees (including Ruff): ${result.confirmed}`,
    `Waitlisted: ${result.waitlisted}`,
    ...(result.rolePreferencesEnabled ? [
    "",
    `📊 Confirmed attendee preference totals (${result.confirmed} attendees, including Ruff)`,
    result.roleSummary.confirmed,
    ...(result.roleSummary.capacity?["",result.roleSummary.capacity]:[]),
    ...(result.waitlisted ? ["",`Waitlist preference totals (${result.waitlisted})`,result.roleSummary.waitlisted] : [])
    ] : [])
  ]
  // Large browser groups may exceed Telegram's message length limit.
  const pages = []
  let page = heading + "\n"
  for (const line of lines) {
    if (page.length + line.length + 1 > 3800) { pages.push(page); page = `${heading} (continued)\n` }
    page += `\n${line}`
  }
  pages.push(page)
  try {
    const telegram = createTelegram(credentials)
    const notify=(chat,message,markup)=>telegram.sendMessage(chat,message,scopeKeyboard(env,markup),undefined,{link_preview_options:{is_disabled:true}})
    if(promotionContacts(result).length>10)await sendPromotionReport(notify,credentials.TELEGRAM_ALLOWED_CHAT_ID,result)
    for (const [index,message] of pages.entries()) await telegram.sendMessage(credentials.TELEGRAM_ALLOWED_CHAT_ID,message,
      scopeKeyboard(env,{inline_keyboard:[[{text:"👥 Manage guests",callback_data:"ew:guests:0"},{text:"🏠 Event menu",callback_data:"ew:menu"}],...((index===pages.length-1&&promotionContacts(result).length<=10)?promotionContactRows(promotionContacts(result)):[])]}),
      undefined,{link_preview_options:{is_disabled:true}})
  } catch {
    console.warn("Ruff Events cancellation notification failed")
  }
}

async function notifyEditedRsvp(env,result){
  const credentials=partyCredentials(env),g=result.editedGuest
  if(!credentials||!g)return
  const message=["✏️ Ruff Events - RSVP updated",`Event: ${result.title}`,`Guest: ${g.name}${g.name!==g.previous.name?` (previously ${g.previous.name})`:""}`,`Telegram: ${g.telegram||"Not provided"}${g.previous.telegram!==g.telegram?` (previously ${g.previous.telegram||"not provided"})`:""}`,...(result.rolePreferencesEnabled?[`Role preferences: ${g.rolePreferences.join(", ")||"Not provided"}`]:[]),...(result.volunteers.positions.length?[`Volunteer positions: ${g.volunteerNames.join(", ")||"None"}`,volunteerSummary(result.volunteers)]:[]),...(result.promotedGuests?.length?["Promoted from waitlist:",...promotionSummaryLines(result)]:[]),...(g.previousGroup?[`Previous Telegram group status: ${g.previousGroup}. Review old membership or pending request manually.`]:[]),"",`Confirmed attendees (including Ruff): ${result.confirmed}`,`Waitlisted: ${result.waitlisted}`,...(result.rolePreferencesEnabled?["",`Confirmed attendee preference totals (${result.confirmed}, including Ruff)`,result.roleSummary.confirmed,...(result.roleSummary.capacity?["",result.roleSummary.capacity]:[]),...(result.waitlisted?["",`Waitlist preference totals (${result.waitlisted})`,result.roleSummary.waitlisted]:[])]:[])].join("\n")
  try{
    const telegram=createTelegram(credentials),notify=(chat,message,markup)=>telegram.sendMessage(chat,message,scopeKeyboard(env,markup),undefined,{link_preview_options:{is_disabled:true}})
    if(promotionContacts(result).length>10)await sendPromotionReport(notify,credentials.TELEGRAM_ALLOWED_CHAT_ID,result)
    await notify(credentials.TELEGRAM_ALLOWED_CHAT_ID,message,{inline_keyboard:[[{text:"👥 Manage guests",callback_data:"ew:guests:0"}],...(promotionContacts(result).length<=10?promotionContactRows(promotionContacts(result)):[])]})
  }catch{console.warn("Ruff Events RSVP edit notification failed")}
}

export async function publicEvent(request, env, ctx) {
  try {
    if (request.method === "GET") {
      if(new URL(request.url).searchParams.get("calendar")==="1"){
        try{const calendar=eventCalendar(await eventCall(env,"calendar"),env.PARTY_EVENT?eventUrl(env):`${EVENT_URL}borkday`,eventIdentity(env));return new Response(calendar,{headers:{...headers,"Content-Type":"text/calendar; charset=utf-8","Content-Disposition":"attachment; filename=ruff-party.ics"}})}catch(error){return json({error:error.message},400)}
      }
      const status=await eventCall(env,"status");if(status.deleted)return json({error:"Event not found."},404)
      return json(visitorState(status))
    }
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
      if (size > 4096) { await reader.cancel(); return json({ error: "Request too large." }, 413) }
      body += decoder.decode(value, { stream: true })
    }
    let data
    try { data = JSON.parse(body + decoder.decode()) } catch { return json({ error: "Invalid request." }, 400) }
    if (!data || !["visit", "rsvp", "attendance_status", "attendance_cancel", "attendance_group_status", "attendance_group_cancel", "attendance_group_opt_in","attendance_edit_details","attendance_edit","attendance_link"].includes(data.action)) return json({ error: "Invalid action." }, 400)
    if (["attendance_group_status","attendance_group_cancel","attendance_link"].includes(data.action) && !validatedReceipts(data.receipts)) return json({error:"Invalid RSVP group."},400)
    if (["attendance_status","attendance_cancel","attendance_group_opt_in","attendance_edit_details","attendance_edit"].includes(data.action) && !validReceipt(data.receipt)) return json({error:"Invalid RSVP receipt."},400)
    const result = await eventCall(env, data.action, { id: data.id, name: data.name, telegram: data.telegram, groupOptIn: data.groupOptIn, rolePreferences:data.rolePreferences, volunteerPositions:data.volunteerPositions, receipt:data.receipt, receipts:data.receipts, crewReceipts:data.crewReceipts, public:true })
    if(result.deleted)return json({error:"Event not found."},404)
    if(data.action==="attendance_link")return json({eventLink:result.hasReceipt?`${EVENT_PATH}${env.PARTY_EVENT?.slug||"borkday"}`:null})
    if (partyCredentials(env) && ((data.action === "rsvp" && result.newGuest) || (data.action==="attendance_edit"&&result.editedGuest) || (["attendance_cancel","attendance_group_cancel"].includes(data.action) && result.canceledGuests?.length))) {
      const notification = data.action === "rsvp" ? notifyNewRsvp(env,result) : data.action==="attendance_edit"?notifyEditedRsvp(env,result):notifyCancellation(env,result)
      if (ctx?.waitUntil) ctx.waitUntil(notification)
      else await notification
    }
    return json(visitorState(result), result.error ? 400 : 200)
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
    prompt = `Review event location before publishing:\n\nHotel / venue: ${values.location}\nAddress: ${values.address}\nRoom: ${values.room || "TBD"}\n\nThe room stays private until you release it using Room visibility. Publish location now?`
    rows.push([draftButton("Publish location", "publish", draft), draftButton("Start over", "restart", draft)])
  } else {
    const prompts = { location: "1/3 — What's the hotel or venue name?", address: "2/3 — What's the full public street address?", room: "3/3 — What's the room or suite number?" }
    prompt = prompts[step] + (values[step] ? `\nCurrent: ${values[step]}` : "") + "\nReply with the new value below."
    if (values[step]) rows.push([draftButton("Keep current", "keep", draft)])
    if (step === "room") rows.push([draftButton("Room TBD", "skip", draft)])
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
  await send(chatId, `Location published. ${pin ? `Map pin: ${pin.lat}, ${pin.lon}. Please verify it on the page; /event_pin can adjust it.` : "Address saved, but no map pin was found. Use /event_pin latitude longitude."}\n${EVENT_URL}`, roomMenu(result))
}

const eventButton = (text, callback_data) => ({text,callback_data})
const backButton = () => eventButton("🏠 Event menu","ew:menu")
const keyboard = (...rows) => ({inline_keyboard:rows})

function eventMenu() {
  return keyboard(
    [eventButton("📋 Event Day","ew:day")],
    [eventButton("📊 Event status","ew:status"),{text:"🌐 Open page",url:EVENT_URL}],
    [eventButton("📝 Event details","ew:section:details"),eventButton("📍 Location & timing","ew:section:location")],
    [eventButton("👥 Guests","ew:section:guests"),eventButton("🎛️ Live controls","ew:controls")],
    [eventButton("⚙️ Admin & archive","ew:section:admin")],
    [eventButton("🗂 All events","ep:list")]
  )
}

function eventSection(section) {
  const sections = {
    details: ["📝 Event details",keyboard(
      [eventButton("🏷️ Edit event title","ew:field:title")],
      [eventButton("🎨 Event artwork","ew:artwork")],
      [eventButton("💬 Welcome text","ew:field:message"),eventButton("📋 Party expectations","ew:field:expectations")],
      [eventButton("📱 Host contact","ew:field:contact")],
      [eventButton("⚙️ Sexual position preferences","ew:role_options")],
      [eventButton("🤝 Volunteers","ew:volunteers")],
      [backButton()]
    )],
    location: ["📍 Location & timing",keyboard(
      [eventButton("🏨 Hotel / venue setup","ew:start")],
      [eventButton("🚪 Update room","ew:field:room"),eventButton("📍 Adjust map pin","ew:field:pin")],
      [eventButton("📱 Host SMS number","ew:field:phone"),eventButton("📝 Arrival instructions","ew:field:arrival")],
      [eventButton("📅 Event date","ew:field:date"),eventButton("🕒 Event times","ew:field:times")],
      [eventButton("🌐 Event time zone","ew:field:timezone")],
      [backButton()]
    )],
    guests: ["👥 Guests & check-in",keyboard(
      [eventButton("📋 Guest list & check-in","ew:guests:0")],
      [eventButton("✅ Clear waitlist","ew:field:clear_waitlist")],
      [eventButton("📊 Preference breakdown","ew:preferences")],
      [eventButton("⚙️ Sexual position preferences","ew:role_options")],
      [eventButton("🤝 Volunteers","ew:volunteers")],
      [eventButton("➕ Add guest","ew:field:add"),eventButton("💬 Add to Telegram group chat","ew:group")],
      [backButton()]
    )],
    admin: ["⚙️ Admin & archive\n\nReset actions require confirmation.",keyboard(
      [eventButton("📚 Past events","ew:archives")],
      [eventButton("📊 Event summary","ew:summary")],
      [eventButton("🗄️ Archive event","ew:archive")],
      [eventButton("⚠️ Clear all guests","ew:clear_guests"),eventButton("🧹 Clear visits","ew:clear_visits")],
      [eventButton("🧹 Clear location","ew:clear_location"),eventButton("🧹 Clear times","ew:clear_times")],
      [eventButton("⚙️ Repair Telegram group connection","ew:group_enable")],
      [backButton()]
    )]
  }
  return Object.hasOwn(sections,section) ? sections[section] : null
}
async function sendArtworkMenu(env,send,chatId) {
  const s=await eventCall(env,"artwork_status")
  await send(chatId,`🎨 Event artwork — ${env.PARTY_EVENT?.slug||"borkday"}
${s.version?"Artwork configured.":"No artwork set."}
Upload a JPEG, PNG or WebP image up to 1 MB. Send as a file to preserve quality. Artwork is visible to anyone with the published event link.`,keyboard(
    [eventButton(s.version?"Replace artwork":"Upload artwork","ew:artwork:start")],
    ...(s.version?[[eventButton("Remove artwork",`ew:art:remove:${s.version}`)]]:[]),
    ...(s.pending?[[eventButton("Cancel upload",`ew:art:cancel:${s.pending}`)]]:[]),
    [backButton()]))
  return true
}
async function sendEventDay(env,send,chatId) {
  const s=await eventCall(env,"status")
  const remaining=Math.max(0,s.confirmed-1-s.checkedIn),ended=s.partyStatus==="ended"
  await send(chatId,`📋 Event Day — ${s.title}

${partyStatuses[s.partyStatus]} | RSVPs ${s.rsvpOpen?"open":"closed"}
Confirmed: ${s.confirmed} (including Ruff)
Guest check-ins: ${s.checkedIn}
Not checked in: ${remaining}
Waitlisted: ${s.waitlisted}
Capacity: ${s.capacity??"No limit"}
Tracked occupancy: ${s.checkedIn+1} including Ruff (check guests out when they leave)

Room: ${s.room||"TBD"} • ${s.roomReleased&&!ended?"Released":"Hidden"}
Host SMS: ${s.hostPhone?"Configured":"Not set"}
Arrival instructions: ${s.arrival?"Configured":"Not set"}
Announcement: ${s.announcement?"Published":"None"}`,keyboard(
    [eventButton("🔄 Refresh","ew:day"),eventButton("👥 Guest check-in / out","ew:day_guests:0")],
    ...(!ended?[
      [eventButton("🚪 Room & arrival details","ew:room_menu"),eventButton("📣 Announcement","ew:field:announcement")],
      ...(s.room?[[eventButton(s.roomReleased?"🔒 Hide room & arrival info":"🔓 Release room & arrival info",s.roomReleased?"ew:room:hide":"ew:room:show")]]:[]),
      ...(s.waitlisted?[[eventButton("✅ Clear waitlist","ew:field:clear_waitlist")]]:[]),
      [eventButton("⚙️ Live controls","ew:controls"),eventButton("🙋 Volunteers","ew:volunteers")]
    ]:[[eventButton("⚙️ Live controls","ew:controls")]]),
    [eventButton("📊 Event summary","ew:summary"),{text:"Open event page",url:EVENT_URL}],
    [backButton()]))
  return true
}
async function sendDayGuests(env,send,chatId,page=0){
  const s=await eventCall(env,"owner"),guests=confirmedGuests(s)
  const pages=Math.max(1,Math.ceil(guests.length/GUEST_PAGE_SIZE))
  page=Math.max(0,Math.min(page,pages-1))
  const selected=guests.slice(page*GUEST_PAGE_SIZE,(page+1)*GUEST_PAGE_SIZE)
  const rows=selected.map((g,i)=>[eventButton(`${g.checkedIn?"🚪 Check out":"✅ Check in"} #${page*GUEST_PAGE_SIZE+i+1}: ${Array.from(g.name).slice(0,40).join("")}`,`ew:day_check:${g.id}:${g.checkedIn?0:1}:${page}`)])
  const nav=[]
  if(page>0)nav.push(eventButton("Previous",`ew:day_guests:${page-1}`))
  if(page+1<pages)nav.push(eventButton("Next",`ew:day_guests:${page+1}`))
  if(nav.length)rows.push(nav)
  rows.push([eventButton("📋 Event Day","ew:day")])
  await send(chatId,`Guest check-in / out — ${s.title||"Welcome"}
Checked in: ${guests.filter(g=>g.checkedIn).length} / ${guests.length} guests (host excluded)
Page ${page+1} of ${pages}

${selected.map((g,i)=>`#${page*GUEST_PAGE_SIZE+i+1}: ${g.name} — ${g.checkedIn?"Checked in":"Not checked in"}`).join("\n")||"No confirmed guests yet."}`,{inline_keyboard:rows})
  return true
}
function roomMenu(s) {
  const label=s.arrival?"room & arrival info":s.hostPhone?"room & phone":"room number"
  return keyboard([eventButton(s.roomReleased?`🔒 Hide ${label}`:`🔓 Release ${label}`,s.roomReleased?"ew:room:hide":"ew:room:show")],
    [eventButton("📱 Set host SMS number","ew:field:phone")],
    [eventButton("📝 Arrival instructions","ew:field:arrival")],
    [eventButton("🎛️ Live controls","ew:controls"),eventButton("📋 Event Day","ew:day"),backButton()])
}
const roomVisibilityText=s=>`Room: ${s.room||"TBD"}\nHost SMS number: ${s.hostPhone||"Not set"}\n\nArrival instructions:\n${s.arrival||"Not set"}\n\n${s.roomReleased?"Released to confirmed guests using their RSVP browser.":"Hidden until released."} The optional phone number and arrival instructions share the room's release control.`
async function sendControls(env,send,chatId) {
  const s = await eventCall(env,"status")
  const icons = {preparing:"🟡",open:"🟢",full:"🟠",ended:"🔴"}
  const buttons = Object.entries(partyStatuses).map(([key,label])=>eventButton(`${s.partyStatus===key?"✓ ":""}${icons[key]} ${label}`,`ew:party:${key}`))
  const rows = [buttons.slice(0,2),buttons.slice(2)]
  rows.push([eventButton(s.rsvpOpen?"🔒 Close RSVPs":"🔓 Open RSVPs",s.rsvpOpen?"ew:rsvp:close":"ew:rsvp:open")],
    [eventButton("👥 Set capacity","ew:field:capacity"),eventButton("🚪 Room visibility","ew:room_menu")],[eventButton("📋 Event Day","ew:day"),backButton()])
  await send(chatId,`Party: ${partyStatuses[s.partyStatus]}\nRSVPs: ${s.rsvpOpen?"Open":"Closed"}\nAt capacity status places new guests on the waitlist. Ending closes RSVPs and hides private arrival details.`,{inline_keyboard:rows}); return true
}

async function sendVolunteerMenu(env,send,chatId){
  const s=await eventCall(env,"owner"),v=volunteerOptions(s)
  await send(chatId,`🤝 Volunteer signup: ${s.volunteerEnabled?"ON":"OFF"}\n\n${volunteerSummary(v)}\n\nOne person counts once toward the total, even if they choose multiple positions. Turning signup off keeps existing assignments.`,keyboard(
    [eventButton(s.volunteerEnabled?"Turn signup off":"Turn signup on",s.volunteerEnabled?"ew:volunteers:off":"ew:volunteers:on")],
    [eventButton("Set total volunteer limit","ew:field:volunteer_limit")],
    [eventButton("Configure positions and slots","ew:field:volunteer_positions")],
    [eventButton("View volunteer roster","ew:vol_roster:0")],[backButton()]))
  return true
}
async function sendVolunteerRoster(env,send,chatId,page){
  const s=await eventCall(env,"owner"),v=volunteerOptions(s),guests=confirmedGuests(s).filter(g=>volunteerIds(g).length),size=3,pages=Math.max(1,Math.ceil(guests.length/size))
  page=Math.min(page,pages-1)
  const lines=guests.slice(page*size,(page+1)*size).map(g=>`${g.name}${g.telegram?" ("+g.telegram+")":""}: ${volunteerNames(s,g).join(", ")}`)
  const nav=[]
  if(page>0)nav.push(eventButton("Previous",`ew:vol_roster:${page-1}`))
  if(page+1<pages)nav.push(eventButton("Next",`ew:vol_roster:${page+1}`))
  await send(chatId,`🤝 Volunteer roster (${page+1}/${pages})\n\n${volunteerSummary(v)}\n\n${lines.join("\n")||"No volunteers yet."}`,keyboard(...(nav.length?[nav]:[]),[eventButton("Volunteers","ew:volunteers")],[backButton()]))
  return true
}
async function sendFieldDraft(send, chatId, draft) {
  if (!draft) return false
  if (!draft.phase) { await send(chatId, draft.error || "Edit expired. Open /event again.", eventMenu()); return true }
  let prompt, rows = []
  const button = (label, value) => ({text:label, callback_data:`ew:time:${draft.phase}:${value}:${draft.token}`})
  if(draft.kind==="clear_waitlist"){
    if(draft.phase==="order"){
      prompt=`${draft.waitlisted} guest${draft.waitlisted===1?"":"s"} on the waitlist.\n\nHow should guests be selected for this promotion?`
      rows.push([eventButton("🎯 By role preference",`ew:wo:role:${draft.token}`)],[eventButton("🕒 First come, first served",`ew:wo:fifo:${draft.token}`)])
    }else if(draft.phase==="review"){
      const more=draft.value-draft.waitlistNames.length
      prompt=`Confirm ${draft.value} guest${draft.value===1?"":"s"} from the waitlist?\nOrder: ${draft.priority}\n\n${draft.waitlistNames.map(n=>"• "+n).join("\n")}${more?`\n…and ${more} more`:""}\n\nThis overrides total capacity and role capacity for these guests only. Your configured limits, waitlist priority and RSVP status remain unchanged.`
      rows.push([eventButton("Confirm promotion",`ew:save_field:${draft.token}`)])
    }else{
      prompt=`${draft.waitlisted} guest${draft.waitlisted===1?"":"s"} on the waitlist.\nPriority: ${draft.priority}\n\nHow many would you like to confirm? Type a number or choose All. No guests will be removed.`
      const counts=[1,2,3,5].filter(n=>n<=draft.waitlisted)
      if(counts.length)rows.push(counts.map(n=>eventButton(String(n),`ew:wp:${n}:${draft.token}`)))
      if(draft.waitlisted)rows.push([eventButton(`All (${draft.waitlisted})`,`ew:wp:all:${draft.token}`)])
    }
    rows.push([eventButton("Cancel",`ew:cancel_field:${draft.token}`)])
    await send(chatId,(draft.error?`${draft.error}\n\n`:"")+prompt,{inline_keyboard:rows});return true
  }
  if (draft.phase === "review") {
    const label = {title:"Event title",room:"Room",message:"Welcome text",pin:"Map pin",add:"Add guest",times:"Event times",date:"Event date",timezone:"Event time zone",capacity:"Capacity",contact:"Host contact",phone:"Host SMS number",arrival:"Arrival instructions",announcement:"Event announcement (visible to anyone with the link)",expectations:"Party expectations",volunteer_limit:"Total volunteer limit",volunteer_positions:"Volunteer positions",role_capacity:"Role capacity percentages"}[draft.kind]
    const value = draft.kind === "role_capacity" ? draft.value?(topOnlyMode(draft.value)?"100% Top guests; host spot reserved separately":`Top ${draft.value.top}% / Bottom ${draft.value.bottom}%`):"Off" : draft.kind === "volunteer_limit" ? draft.value??"Sum of position limits" : draft.kind === "volunteer_positions" ? draft.value.map(p=>p.name+" | "+p.limit).join("\n")||"(clear)" : draft.kind === "title" ? draft.value || "Welcome" : draft.kind === "pin" ? `${draft.value.lat}, ${draft.value.lon}` : draft.kind === "times" ? scheduleLabel(draft.value) : draft.kind === "date" ? displayDate(draft.value) : draft.kind === "room" ? draft.value || "TBD" : draft.value || "(clear)"
    if (longField(draft.kind) && draft.value) {
      // Send long plain-text previews in Telegram-sized chunks without splitting emoji surrogate pairs.
      let chunk = "", parts = []
      for (const char of draft.value) { if (chunk.length + char.length > 3500) { parts.push(chunk); chunk = "" } chunk += char }
      if (chunk) parts.push(chunk)
      for (let i = 0; i < parts.length; i++) await send(chatId, `${label} preview (${i+1}/${parts.length})\n\n${parts[i]}`)
      prompt = `Save and publish the ${label.toLowerCase()} above?`
    } else prompt = `Review ${label.toLowerCase()}:\n\n${draft.kind === "capacity" && draft.value === null ? "No limit" : value}\n\nSave this change?${draft.kind === "room" ? " Release it separately to show it on the page." : draft.kind==="phone" ? " Changing a number locks the room and phone until you release them again. Clearing it removes only the number." : draft.kind==="arrival"?" Visible only to confirmed guests after room release. If the room is already released, saving updates the note immediately.": ""}`
    rows.push([{text:"Save",callback_data:`ew:save_field:${draft.token}`}])
    if (longField(draft.kind)) rows.push([{text:"Continue editing",callback_data:`ew:resume_message:${draft.token}`}])
  } else if (draft.kind === "times") {
    if (draft.phase === "start") {
      prompt = "Choose the event start time, or type a custom time like 2:30 PM or 14:30. Times are local to the venue. Choose TBD if the schedule is not confirmed."
      rows.push([button("Time TBD (start and end)","tbd")])
      const picks = [720,900,1020,1080,1140,1200,1260,1320,1380,0]
      for (let i = 0; i < picks.length; i += 2) rows.push(picks.slice(i,i+2).map(t => button(formatTime(t),t)))
    } else {
      prompt = `Start: ${formatTime(draft.start)}. Choose an end time, type a custom time, or select Until we finish or TBD.`
      rows.push([button("Until we finish","until"),button("End time TBD","tbd")])
      for (let i = 1; i <= 4; i += 2) rows.push([i,i+1].map(h => { const minute = (draft.start + h*60)%1440; return button(`${formatTime(minute)} (+${h}h)`,minute) }))
    }
  } else if (draft.kind === "date") {
    const [year,month] = draft.month.split("-").map(Number)
    const dt = new Date(Date.UTC(year, month-1, 1))
    const monthName = new Intl.DateTimeFormat("en-US",{month:"long",year:"numeric",timeZone:"UTC"}).format(dt)
    prompt = `Choose the event date: ${monthName}. Or type YYYY-MM-DD or TBD.`
    const days = new Date(Date.UTC(year,month,0)).getUTCDate()
    for (let day=1; day<=days; day+=7) rows.push(Array.from({length:Math.min(7,days-day+1)},(_,i)=>({text:String(day+i),callback_data:`ew:date:${draft.month}-${String(day+i).padStart(2,"0")}:${draft.token}`})))
    const previous = new Date(Date.UTC(year,month-2,1)).toISOString().slice(0,7), next = new Date(Date.UTC(year,month,1)).toISOString().slice(0,7)
    const nav = []
    if (validMonth(previous)) nav.push({text:"Previous month",callback_data:`ew:month:${previous}:${draft.token}`})
    if (validMonth(next)) nav.push({text:"Next month",callback_data:`ew:month:${next}:${draft.token}`})
    if (nav.length) rows.push(nav)
    rows.push([{text:"Date TBD",callback_data:`ew:date:clear:${draft.token}`}])
  } else if (draft.kind === "role_capacity") {
    prompt = `Current: ${draft.current?`Top ${draft.current.top}% / Bottom ${draft.current.bottom}%`:"Off"}\n\nEnter two whole percentages (Top first), totaling at most 100. Vers and Top/Bottom can fill either allocation. Side-only and unspecified count toward the Bottom allocation. For 100% Top guests, Ruff has a separate host spot and only Top-capable guests qualify. Existing confirmed attendees keep their spots.`
    rows.push([eventButton("50 / 50",`ew:rcap:${draft.token}:50:50`),eventButton("60 / 40",`ew:rcap:${draft.token}:60:40`)],[eventButton("70 / 30",`ew:rcap:${draft.token}:70:30`),eventButton("100% Top guests (Ruff separate)",`ew:rcap:${draft.token}:100:0`)],[eventButton("Turn limits off",`ew:rcap:${draft.token}:0:0`)])
  } else if (longField(draft.kind)) {
    const label = draft.kind === "message" ? "Welcome text" : "Party expectations"
    const length = draft.parts.join("\n\n").length
    prompt = `${label}: ${length.toLocaleString("en-US")} / ${WELCOME_LIMIT.toLocaleString("en-US")} characters.\n\nSend one or more messages. Use line breaks in one message, or send each paragraph separately. Separate messages are joined with a blank line. Tap Review when you're done.`
    if (draft.parts.length) rows.push([{text:`Review ${label.toLowerCase()}`,callback_data:`ew:review_message:${draft.token}`},{text:"Undo last part",callback_data:`ew:undo_message:${draft.token}`}])
    rows.push([{text:`Clear ${label.toLowerCase()}`,callback_data:`ew:clear_message:${draft.token}`}])
  } else {
    prompt = {announcement:`Current announcement: ${draft.current||"None"}\n\nEnter a public event update (up to 2000 characters), or - to clear it. Do not include private room/access details here.`,timezone:`Current time zone: ${draft.current}. Enter an IANA time zone, for example America/New_York (Atlanta), Europe/London or Europe/Brussels.`,title:`Current title: ${draft.current}\n\nEnter the new event title (up to 100 characters, emoji welcome), or - to restore Welcome.`,room:"Enter the room or suite number, or select Room TBD.",pin:"Enter latitude and longitude, separated by a space or comma. Example: 33.76, -84.39",add:"Enter the guest's name or unique handle.",capacity:"Enter the total capacity, including Ruff, or - for no limit.",contact:"Enter the Telegram handle to display publicly, or - to hide it.",arrival:`Current arrival instructions:\n${draft.current||"Not set"}\n\nSend a message with the floor, elevator, entrance or other arrival details (up to ${ARRIVAL_LIMIT} characters, line breaks and emoji welcome). Enter - to clear. Only confirmed guests can view these after room release.`,phone:`Current SMS number: ${draft.current||"Not set"}. Enter your 10-digit US number or international number with +country code, or - to remove it. Only confirmed guests can see it after room release.`,volunteer_limit:`Current total: ${draft.current??"Sum of positions"}. Enter 1–500 or - for automatic total.`,volunteer_positions:`Send the full list of positions, one per line, including slots. Example:\nCheck-in | 2\nCleanup | 3\n\nCurrent:\n${(draft.current instanceof Array?draft.current:[]).map(p=>p.name+" | "+p.limit).join("\n")||"None"}\n\nSend - to clear unoccupied positions.`}[draft.kind]
    if (draft.kind === "room") rows.push([{text:"Room TBD",callback_data:`ew:room_tbd:${draft.token}`}])
  }
  rows.push([{text:"Cancel",callback_data:`ew:cancel_field:${draft.token}`}])
  await send(chatId, (draft.error ? `${draft.error}\n\n` : "") + prompt, {inline_keyboard:rows})
  return true
}

function guestLine(guest, number, includePreferences = false) {
  const roles = includePreferences ? validatedRoles(guest.rolePreferences) : null
  return `#${number}  ${guest.name}${guest.telegram ? ` - ${guest.telegram}${guest.groupOptIn ? " (Telegram group chat invite requested)" : " (contact only)"}` : ""}${guest.waiting ? " [waitlisted]" : guest.checkedIn ? " [checked in]" : ""}${guest.groupRequest ? ` [Group: ${guest.groupRequest.status}]` : ""}${roles?.length ? `\n   Preferences: ${roles.join(", ")}` : ""}`
}

async function sendGroupPage(env,send,chatId,requestedPage=0) {
  const s=await eventCall(env,"owner"), roster=numberedRoster(s)
  const guests=confirmedGuests(s).filter(g=>g.groupOptIn && g.telegram)
  const pages=Math.max(1,Math.ceil(guests.length/GUEST_PAGE_SIZE)), page=Math.min(requestedPage,pages-1)
  const slice=guests.slice(page*GUEST_PAGE_SIZE,(page+1)*GUEST_PAGE_SIZE)
  const lines=[`Guests requesting to join the Telegram group chat: ${guests.length}`,s.groupChat?"Group connected — approve or deny requests here.":"Group not connected. Add the bot as an administrator in your private group, then select Connect Telegram group below.",`Awaiting guest: ${guests.filter(g=>!g.groupRequest).length} | Pending approval: ${guests.filter(g=>g.groupRequest?.status==="pending").length} | Approved: ${guests.filter(g=>g.groupRequest?.status==="approved").length} | Denied: ${guests.filter(g=>g.groupRequest?.status==="denied").length}`]
  const rows=[]
  if(!guests.length) lines.push("No confirmed guests have requested a Telegram group chat invitation yet.")
  for(const g of slice){
    const n=roster.indexOf(g)+1;lines.push(guestLine(g,n))
    if(g.groupRequest?.status==="pending")rows.push([eventButton(`✅ Add #${n}`,`ew:join:approve:${g.groupRequest.token}`),eventButton(`❌ Deny #${n}`,`ew:join:deny:${g.groupRequest.token}`)])
  }
  if(pages>1){lines.push(`Page ${page+1} of ${pages}`); const nav=[];if(page>0)nav.push(eventButton("Previous",`ew:group:${page-1}`));if(page+1<pages)nav.push(eventButton("Next",`ew:group:${page+1}`));rows.push(nav)}
  if(!s.groupChat)rows.push([eventButton("🔗 Connect Telegram group","ew:group_picker")])
  rows.push([eventButton("👥 Guests menu","ew:section:guests"),backButton()])
  await send(chatId,lines.join("\n\n"),keyboard(...rows));return true
}

async function sendRoleEditor(send,chatId,draft){
  if(draft.error){await send(chatId,draft.error,keyboard([eventButton("Guest list","ew:guests:0"),eventButton("Preference settings","ew:role_options")],[backButton()]));return true}
  const picks=roleOptions.map((role,i)=>eventButton(`${draft.roles.includes(role)?"✅":"⬜"} ${role}`,`ew:rp:${draft.token}:${i}:${draft.roles.includes(role)?0:1}`))
  await send(chatId,`Edit preferences for ${draft.name}\n\nSelect all that apply, then Save. ${draft.target==="host"?"Your preferences are private to this event.":"Only record preferences the guest has shared with you."}\n\nSelected: ${roleLabel(draft.roles)}`,keyboard(picks.slice(0,2),picks.slice(2),[eventButton("Clear selection",`ew:rc:${draft.token}`)],[eventButton("💾 Save",`ew:rs:${draft.token}`),eventButton("Cancel",`ew:rx:${draft.token}`)]))
  return true
}

async function sendPreferenceBreakdown(env,send,chatId) {
  const s = await eventCall(env,"owner")
  const confirmed = confirmedGuests(s), waiting = waitlistedGuests(s)
  if(!s.rolePreferencesEnabled){await send(chatId,"Sexual position preferences are turned off for this event. Saved selections are retained privately.",keyboard([eventButton("Preference settings","ew:role_options")],[backButton()]));return true}
  await send(chatId,[
    "📊 Role preference breakdown",
    "",
    `Confirmed attendees: ${confirmedCount(s)} (including Ruff)`,
    `Confirmed guests: ${confirmed.length}`,
    `Ruff (host): ${roleLabel(hostRoles(s))}`,
    "",
    "Confirmed preference totals (including Ruff):",
    roleSummary(s).confirmed,
    "",capacityText(s),
    "",
    `Waitlisted guests: ${waiting.length}`,
    roleBreakdown(waiting),
    "",
    "Each confirmed attendee (including Ruff) and each waitlisted guest counts exactly once in their respective totals."
  ].join("\n"),keyboard([eventButton("🔄 Refresh","ew:preferences"),eventButton("📋 Guest list","ew:guests:0")],
    ...(s.partyStatus!=="ended"?[[eventButton("🐾 My preferences","ew:roles:host")]]:[]),
    [eventButton("👥 Guests menu","ew:section:guests"),backButton()]))
  return true
}

async function sendEventSummary(env,send,chatId){
  const s=await eventCall(env,"summary"),m=s.metrics,confirmed=s.confirmed-1
  const rate=s.visits?`${(100*s.guestCount/s.visits).toFixed(1)} active RSVPs per 100 visits`:"Not available (no visits)"
  const attendanceRate=confirmed?`${(100*s.checkedIn/confirmed).toFixed(1)}%`:"Not available"
  await send(chatId,["📊 Event summary",s.title,displayDate(s.eventDate),`Party: ${partyStatuses[s.partyStatus]}`,"",`Recorded link visits: ${s.visits}`,`Active guest RSVPs: ${s.guestCount} (excludes Ruff)`,`Confirmed attendees: ${s.confirmed} (includes Ruff)`,`Waitlisted: ${s.waitlisted}`,`Checked in: ${s.checkedIn} of ${confirmed} confirmed guests (${attendanceRate})`,`Telegram group approvals: ${s.groupApproved}`,...(s.rolePreferencesEnabled?["",s.roleCapacitySummary,""]:[]),...(s.volunteers.positions.length?["",volunteerSummary(s.volunteers),""]:[]),`RSVPs / visits: ${rate}`,"Not unique-person conversion; crews and manual RSVPs may exceed visits.","",`Tracked since ${m.startedAt.slice(0,10)} UTC:`,`Guests already registered when tracking began: ${m.baseline}`,`New web RSVPs: ${m.webCreated}`,`New owner-added RSVPs: ${m.ownerCreated}`,`Guest cancellations: ${m.guestCanceled}`,`Owner removals / clears: ${m.ownerRemoved}`,"Earlier cancellations are not recoverable."].join("\n"),keyboard([eventButton("🔄 Refresh","ew:summary"),eventButton("📚 Past events","ew:archives")],[backButton()]))
  return true
}

async function sendGuestPage(env, send, chatId, requestedPage = 0) {
  const s = await eventCall(env, "owner")
  const roster = numberedRoster(s)
  const pages = Math.max(1, Math.ceil(roster.length / GUEST_PAGE_SIZE))
  const page = Math.max(0, Math.min(requestedPage, pages - 1))
  const guests = roster.slice(page * GUEST_PAGE_SIZE, (page + 1) * GUEST_PAGE_SIZE)
  const rows = guests.map((g,i) => {
    const n = page*GUEST_PAGE_SIZE+i+1
    const row = [{ text: `❌ Remove #${n}: ${Array.from(g.name).slice(0, 40).join("")}`, callback_data: `ew:remove:${g.id}` }]
    if (!g.waiting) row.push({text:`${g.checkedIn?"↩️ Undo":"✅ Check in"} #${n}`,callback_data:`ew:check:${g.id}:${g.checkedIn?0:1}`})
    if(s.rolePreferencesEnabled&&s.partyStatus!=="ended")row.push(eventButton(`✏️ #${n} roles`,`ew:roles:${g.id}`))
    return row
  })
  const nav = []
  if (page > 0) nav.push({ text: "⬅️ Previous", callback_data: `ew:guests:${page - 1}` })
  if (page + 1 < pages) nav.push({ text: "Next ➡️", callback_data: `ew:guests:${page + 1}` })
  if (nav.length) rows.push(nav)
  if(s.rolePreferencesEnabled&&s.partyStatus!=="ended")rows.push([eventButton("🐾 My preferences (Ruff)","ew:roles:host")])
  rows.push([eventButton("📊 Preference breakdown","ew:preferences")])
  if(waitlistedGuests(s).length&&s.partyStatus!=="ended")rows.push([eventButton("✅ Clear waitlist","ew:field:clear_waitlist")])
  rows.push([eventButton("➕ Add guest","ew:field:add"),eventButton("💬 Add to Telegram group chat","ew:group")])
  rows.push([eventButton("👥 Guests menu","ew:section:guests"),backButton()])
  await send(chatId, `Confirmed attendees: ${confirmedCount(s)}${pages > 1 ? ` (page ${page + 1} of ${pages})` : ""}\nWaitlisted: ${waitlistedGuests(s).length}${s.rolePreferencesEnabled&&s.rolePriorityEnabled?" (Top → Vers → Bottom → other)":""}\nGuests checked in: ${confirmedGuests(s).filter(g=>g.checkedIn).length}\n\nRuff — host (always included)${s.rolePreferencesEnabled?"\n   Preferences: "+roleLabel(hostRoles(s)):""}${guests.length ? `\n${guests.map((g,i)=>guestLine(g,page*GUEST_PAGE_SIZE+i+1,s.rolePreferencesEnabled)).join("\n")}` : "\nNo other confirmed guests yet."}`, { inline_keyboard: rows })
  return true
}

async function sendAdminPrompt(env, send, chatId, kind, id) {
  const action = await eventCall(env, "admin_prompt", { kind, id })
  if (action.error) { await send(chatId, action.error); return true }
  const prompt = kind === "archive" ? "Archive this event's aggregate statistics and clear all current details, visits, guest records and contacts? The page will reset with RSVPs closed. This cannot be undone." : kind === "remove" ? `Remove guest #${action.number}: ${action.name}?` : kind === "clear_guests" ? `Clear all ${action.guestCount} guest RSVPs, including their Telegram usernames and group preferences? Ruff remains counted as host. This cannot be undone.` : kind === "clear_visits" ? `Reset the event visit counter from ${action.visits} to zero and clear its visit records? This cannot be undone.` : kind === "clear_times" ? "Clear the published start and end times?" : "Clear the hotel, address, room, map pin and arrival instructions?"
  const label = {archive:"Yes, archive and reset",remove:"Remove guest",clear_guests:"Yes, clear all guests",clear_visits:"Yes, reset visits",clear_times:"Yes, clear times",clear_location:"Yes, clear location"}[kind]
  await send(chatId, `${prompt}\n\nThis only affects the event page. Ruff Beacon remains unchanged.`, { inline_keyboard: [[{ text: label, callback_data: `ew:confirm:${action.token}` }], [{ text: "Cancel", callback_data: `ew:abort:${action.token}` }]] })
  return true
}

export async function handleEventCallback(callback, env, send, answer, chatId, callbackId) {
  if (!callback.startsWith("ew:")) return false
  await answer(callbackId, "Event welcome")
  if (!env.EVENT_WELCOME) { await send(chatId, "Event service unavailable."); return true }
  if(callback==="ew:day")return sendEventDay(env,send,chatId)
  if(callback==="ew:artwork")return sendArtworkMenu(env,send,chatId)
  if(callback==="ew:artwork:start"){
    const draft=await eventCall(env,"artwork_start")
    if(draft.error){await send(chatId,draft.error);return true}
    await send(chatId,`🎨 Send event artwork for ${env.PARTY_EVENT?.slug||"borkday"} in this chat within 15 minutes. JPEG, PNG or WebP, up to 1 MB. Your previous artwork stays until the upload succeeds.`,keyboard([eventButton("Cancel upload",`ew:art:cancel:${draft.token}`)]));return true
  }
  const art=/^ew:art:(cancel|remove|yes):([a-f0-9-]{36})$/.exec(callback)
  if(art){
    if(art[1]==="remove"){await send(chatId,"Remove the current artwork from this event?",keyboard([eventButton("Yes, remove artwork",`ew:art:yes:${art[2]}`)],[eventButton("Cancel","ew:artwork")]));return true}
    const result=await eventCall(env,art[1]==="cancel"?"artwork_cancel":"artwork_remove",{token:art[2],version:art[2]})
    if(result.error)await send(chatId,result.error)
    return sendArtworkMenu(env,send,chatId)
  }
  const dayGuests=/^ew:day_guests:(\d{1,3})$/.exec(callback)
  if(dayGuests)return sendDayGuests(env,send,chatId,Number(dayGuests[1]))
  const dayCheck=/^ew:day_check:(\d+):([01]):(\d{1,3})$/.exec(callback)
  if(dayCheck){const result=await eventCall(env,"check_in",{id:Number(dayCheck[1]),value:dayCheck[2]==="1"});if(result.error)await send(chatId,result.error);return sendDayGuests(env,send,chatId,Number(dayCheck[3]))}
  if (callback === "ew:menu") return handleEventCommand("/event", env, send, chatId)
  if (callback.startsWith("ew:section:")) {
    const section = eventSection(callback.slice("ew:section:".length))
    if (!section) { await send(chatId,"Unknown menu. Use /event.",eventMenu()); return true }
    await send(chatId,...section)
    return true
  }
  if (callback === "ew:status") return handleEventCommand("/event_status", env, send, chatId)
  if (callback === "ew:summary") return sendEventSummary(env,send,chatId)
  if (callback === "ew:group") return sendGroupPage(env,send,chatId)
  const groupPage=/^ew:group:(\d+)$/.exec(callback)
  if(groupPage)return sendGroupPage(env,send,chatId,Number(groupPage[1]))
  if(callback === "ew:group_picker") {
    const picker=await eventCall(env,"group_picker_start")
    if(picker.error){await send(chatId,picker.error);return true}
    await send(chatId,"Select your private event group using the keyboard below. The Ruff Events bot must already be an administrator with permission to invite users.",{keyboard:[[{text:"🔗 Select event group",request_chat:{request_id:picker.requestId,chat_is_channel:false,chat_has_username:false,chat_is_created:true,bot_is_member:true,request_title:true}}]],resize_keyboard:true,one_time_keyboard:true})
    return true
  }
  if(callback === "ew:group_enable") {
    const credentials=partyCredentials(env)
    if(!credentials){await send(chatId,"Dedicated party bot credentials are not configured.");return true}
    try{await createTelegram(credentials).enablePartyJoinRequests();const s=await eventCall(env,"owner");await send(chatId,s.groupChat ? "✅ Telegram join-request updates refreshed. Your existing group connection and guest approvals are unchanged." : "✅ Join-request updates enabled. Add this bot as a group administrator with invite permissions, then select Connect Telegram group.",s.groupChat ? keyboard([eventButton("👥 Group requests","ew:group")],backButton()) : keyboard([eventButton("🔗 Connect Telegram group","ew:group_picker")],backButton()))}
    catch{await send(chatId,"Could not enable Telegram join-request updates. Try again later.")}
    return true
  }
  const joinDecision=/^ew:join:(approve|deny):([a-f0-9-]{36})$/.exec(callback)
  if(joinDecision){
    const credentials=partyCredentials(env),approve=joinDecision[1]==="approve",token=joinDecision[2]
    if(!credentials){await send(chatId,"Party bot not configured.");return true}
    const claim=await eventCall(env,"group_decision_start",{token,approve})
    if(claim.error){await send(chatId,claim.error);return true}
    let success=false
    try{await createTelegram(credentials).decideGroupRequest(claim.chatId,claim.userId,approve);success=true}catch{}
    const saved=await eventCall(env,"group_decision_finish",{token,approve,success})
    await send(chatId,saved.error || (success ? `${approve?"✅ Approved":"❌ Denied"} group access for ${claim.name}.` : "Telegram could not process the request. It remains pending; check the group and retry."),keyboard([eventButton("👥 Group requests","ew:group")]))
    return true
  }
  if(callback==="ew:volunteers"||callback==="ew:volunteers:on"||callback==="ew:volunteers:off"){
    if(callback!=="ew:volunteers"){const result=await eventCall(env,"volunteer_enabled",{value:callback.endsWith(":on")});if(result.error)await send(chatId,result.error)}
    return sendVolunteerMenu(env,send,chatId)
  }
  const volPage=/^ew:vol_roster:(\d+)$/.exec(callback)
  if(volPage)return sendVolunteerRoster(env,send,chatId,Number(volPage[1]))
  if(callback==="ew:role_options"||callback==="ew:role_options:on"||callback==="ew:role_options:off"||callback==="ew:role_priority:on"||callback==="ew:role_priority:off"){
    if(callback.startsWith("ew:role_options:")){const result=await eventCall(env,"role_preferences_enabled",{value:callback.endsWith(":on")});await sendPromotionReport(send,chatId,result)}
    if(callback.startsWith("ew:role_priority:")){const result=await eventCall(env,"role_priority_enabled",{value:callback.endsWith(":on")});if(result.error)await send(chatId,result.error)}
    const s=await eventCall(env,"owner")
    await send(chatId,`Sexual position preferences (Top, Bottom, Vers and Side): ${s.rolePreferencesEnabled?"ON":"OFF"} for this event. Existing preferences are retained when turned off.${s.rolePreferencesEnabled?"\n\nYour preferences: "+roleLabel(hostRoles(s))+"\nWaitlist priority: "+(s.rolePriorityEnabled?"Top → Vers → Bottom → other":"Signup order")+"\n\n"+capacityText(s):""}\n\nPriority only affects future promotions. Confirmed guests keep their places.`,keyboard(
      [eventButton(s.rolePreferencesEnabled?"Turn off":"Turn on",s.rolePreferencesEnabled?"ew:role_options:off":"ew:role_options:on")],
      ...(s.rolePreferencesEnabled&&s.partyStatus!=="ended"?[[eventButton("🐾 My preferences","ew:roles:host"),eventButton("👥 Edit guest preferences","ew:guests:0")],[eventButton(s.rolePriorityEnabled?"Use signup order":"Prioritize Top → Vers → Bottom",s.rolePriorityEnabled?"ew:role_priority:off":"ew:role_priority:on")],[eventButton("Set Top / Bottom capacity %","ew:field:role_capacity")]]:[]),[backButton()]))
    return true
  }
  const roleTarget=/^ew:roles:(host|\d+)$/.exec(callback)
  if(roleTarget)return sendRoleEditor(send,chatId,await eventCall(env,"role_edit_start",{target:roleTarget[1]==="host"?"host":Number(roleTarget[1])}))
  const rolePick=/^ew:rp:([a-f0-9-]{36}):([0-3]):([01])$/.exec(callback)
  if(rolePick)return sendRoleEditor(send,chatId,await eventCall(env,"role_edit_pick",{token:rolePick[1],index:Number(rolePick[2]),selected:rolePick[3]==="1"}))
  const roleAction=/^ew:r([csx]):([a-f0-9-]{36})$/.exec(callback)
  if(roleAction){
    const action={c:"clear",s:"save",x:"cancel"}[roleAction[1]],result=await eventCall(env,"role_edit_"+action,{token:roleAction[2]})
    if(action==="clear"||result.error)return sendRoleEditor(send,chatId,result)
    await sendPromotionReport(send,chatId,result)
    await send(chatId,result.canceled?"Preference edit canceled. No changes made.":`Preferences saved for ${result.name}: ${roleLabel(result.roles)}\n\nConfirmed preference totals (including Ruff):\n${result.roleSummary.confirmed}${result.roleSummary.capacity?"\n\n"+result.roleSummary.capacity:""}${result.promotedGuests?.length?"\n\nPromoted from waitlist: "+`${result.promotedGuests.length} guest(s) confirmed. See promotion report.`:""}`,keyboard([eventButton("Preference breakdown","ew:preferences"),eventButton("Guest list","ew:guests:0")],[backButton()]))
    return true
  }
  if (callback === "ew:preferences") return sendPreferenceBreakdown(env,send,chatId)
  if (callback === "ew:controls") return sendControls(env,send,chatId)
  if (callback === "ew:room_menu") return handleEventCommand("/event_room_visibility",env,send,chatId)
  if (callback === "ew:archives") return handleEventCommand("/event_archives",env,send,chatId)
  const control = /^ew:(party|rsvp|room):(preparing|open|full|ended|close|show|hide)$/.exec(callback)
  if (control) {
    const [,kind,value] = control
    const result = await eventCall(env,kind === "party" ? "party_status" : kind === "rsvp" ? "rsvp_open" : "room_release",{value:kind === "party" ? value : kind === "rsvp" ? value === "open" : value === "show"})
    if (result.error) { await send(chatId,result.error,eventMenu()); return true }
    if (kind === "room") { await send(chatId,roomVisibilityText(result),roomMenu(result)); return true }
    await sendPromotionReport(send,chatId,result)
    return sendControls(env,send,chatId)
  }
  const check = /^ew:check:(\d+):([01])$/.exec(callback)
  if (check) { const result=await eventCall(env,"check_in",{id:Number(check[1]),value:check[2]==="1"}); if(result.error) await send(chatId,result.error); return sendGuestPage(env,send,chatId) }
  const field = /^ew:field:(title|room|message|pin|add|times|date|capacity|contact|phone|arrival|announcement|expectations|timezone|volunteer_limit|volunteer_positions|role_capacity|clear_waitlist)$/.exec(callback)
  if (field) return sendFieldDraft(send, chatId, await eventCall(env,"field_start",{kind:field[1]}))
  const waitlistOrder=/^ew:wo:(role|fifo):([a-f0-9-]{36})$/.exec(callback)
  if(waitlistOrder){const draft=await eventCall(env,"field_waitlist_order",{token:waitlistOrder[2],order:waitlistOrder[1]});return sendFieldDraft(send,chatId,draft||{error:"Waitlist promotion expired. Open Clear waitlist again."})}
  const waitlistPick=/^ew:wp:(\d{1,3}|all):([a-f0-9-]{36})$/.exec(callback)
  if(waitlistPick){const draft=await eventCall(env,"field_get",{token:waitlistPick[2]});if(draft?.kind!=="clear_waitlist"||draft.phase!=="input"){await send(chatId,"Waitlist promotion expired. Open Clear waitlist again.");return true}return sendFieldDraft(send,chatId,await eventCall(env,"field_enter",{token:waitlistPick[2],phase:"input",value:waitlistPick[1]}))}
  const roleCapPick=/^ew:rcap:([a-f0-9-]{36}):(\d{1,3}):(\d{1,3})$/.exec(callback)
  if(roleCapPick){const draft=await eventCall(env,"field_get",{token:roleCapPick[1]});if(draft?.kind!=="role_capacity"||draft.phase!=="input"){await send(chatId,"Role capacity edit expired.");return true}return sendFieldDraft(send,chatId,await eventCall(env,"field_enter",{token:roleCapPick[1],value:roleCapPick[2]==="0"&&roleCapPick[3]==="0"?"-":roleCapPick[2]+" "+roleCapPick[3]}))}
  const datePick = /^ew:date:(\d{4}-\d{2}-\d{2}|clear):([a-f0-9-]{36})$/.exec(callback)
  const monthPick = /^ew:month:(\d{4}-\d{2}):([a-f0-9-]{36})$/.exec(callback)
  const messageAction = /^ew:(review_message|clear_message|undo_message|resume_message):([a-f0-9-]{36})$/.exec(callback)
  if (datePick || monthPick || messageAction) {
    const result = datePick ? await eventCall(env,"field_enter",{token:datePick[2],phase:"input",value:datePick[1]==="clear"?"-":datePick[1]}) : monthPick ? await eventCall(env,"field_month",{token:monthPick[2],month:monthPick[1]}) : await eventCall(env,`field_${messageAction[1]}`,{token:messageAction[2]})
    if (!result) await send(chatId,"Edit expired. Open /event again.")
    else await sendFieldDraft(send,chatId,result)
    return true
  }
  const pick = /^ew:time:(start|end):(\d{1,4}|until|tbd):([a-f0-9-]{36})$/.exec(callback)
  if (pick) {
    const data = {phase:pick[1],token:pick[3],...(["until","tbd"].includes(pick[2]) ? {value:pick[2]} : {minute:Number(pick[2])})}
    const result = await eventCall(env,"field_enter",data)
    if (!result) await send(chatId,"Edit expired. Open /event again.")
    else await sendFieldDraft(send,chatId,result)
    return true
  }
  const roomTbd = /^ew:room_tbd:([a-f0-9-]{36})$/.exec(callback)
  if(roomTbd){
    const draft=await eventCall(env,"field_get",{token:roomTbd[1]})
    if(draft?.kind!=="room"||draft.phase!=="input"){await send(chatId,"Room edit expired. Open Update room again.");return true}
    return sendFieldDraft(send,chatId,await eventCall(env,"field_enter",{token:roomTbd[1],phase:"input",value:"TBD"}))
  }
  const fieldAction = /^ew:(save_field|cancel_field):([a-f0-9-]{36})$/.exec(callback)
  if (fieldAction) {
    const result = await eventCall(env,fieldAction[1] === "save_field" ? "field_save" : "field_cancel",{token:fieldAction[2]})
    if (!result || result.error) await send(chatId,result?.error || "Edit expired. Open /event again.")
    else if (result.canceled) await send(chatId,"Canceled. Published details are unchanged.",eventMenu())
    else if(result.saved==="clear_waitlist")await sendPromotionReport(send,chatId,result)
    else if (result.saved === "add") { await send(chatId,result.attendance === "waitlisted" ? "Guest added to waitlist." : "Guest confirmed."); await sendGuestPage(env,send,chatId) }
    else if(result.saved==="role_capacity"){await sendPromotionReport(send,chatId,result);return handleEventCallback("ew:role_options",env,send,async()=>{},chatId,callbackId)}
    else if(result.saved==="capacity"&&result.promotedGuests?.length)await sendPromotionReport(send,chatId,result)
    else if (result.saved?.startsWith("volunteer_")) return sendVolunteerMenu(env,send,chatId)
    else if(result.saved==="announcement")return sendEventDay(env,send,chatId)
    else if(result.saved==="phone"||result.saved==="arrival")await send(chatId,roomVisibilityText(result),roomMenu(result))
    else if (result.saved === "room") await send(chatId,`Room saved. ${!result.room ? "Room TBD." : result.roomReleased ? "Currently visible." : "Use Release room number to show it."}`,roomMenu(result))
    else await send(chatId,`Event updated.\n${EVENT_URL}`,eventMenu())
    return true
  }
  const guestPage = /^ew:guests:(\d{1,3})$/.exec(callback)
  if (guestPage) return sendGuestPage(env, send, chatId, Number(guestPage[1]))
  const guestRemove = /^ew:remove:(\d+)$/.exec(callback)
  if (guestRemove) return sendAdminPrompt(env, send, chatId, "remove", Number(guestRemove[1]))
  if (["ew:clear_guests","ew:clear_visits","ew:clear_location","ew:clear_times","ew:archive"].includes(callback)) return sendAdminPrompt(env, send, chatId, callback.slice(3))
  const adminAction = /^ew:(confirm|abort):([a-f0-9-]{36})$/.exec(callback)
  if (adminAction) {
    const result = await eventCall(env, adminAction[1] === "confirm" ? "admin_confirm" : "admin_cancel", { token: adminAction[2] })
    if (result.error) await send(chatId, result.error)
    else if (result.canceled) await send(chatId, "Canceled. Nothing has changed.")
    else if (result.completed === "clear_visits") await send(chatId, "Event visits reset to 0. Guest list and Ruff Beacon are unchanged.", eventMenu())
    else if (result.completed === "archive") await send(chatId,"Event archived and reset. RSVPs are closed until you reopen them.",eventMenu())
    else if (result.completed === "clear_location" || result.completed === "clear_times") await send(chatId, result.completed === "clear_location" ? "Event location cleared." : "Event times cleared.", eventMenu())
    else {
      await send(chatId, result.completed === "clear_guests" ? "All event guest RSVPs cleared. Ruff remains counted as host. Visit count and Ruff Beacon are unchanged." : "Guest removed.")
      await sendPromotionReport(send,chatId,result)
      await sendGuestPage(env, send, chatId)
    }
    return true
  }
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
    const fieldDraft = await eventCall(env, "field_enter", { value: message })
    if (fieldDraft) return sendFieldDraft(send,chatId,fieldDraft)
    const draft = await eventCall(env, "draft_enter", { value: message, kind: message === "-" ? "skip" : "text" })
    return sendDraft(send, chatId, draft)
  }
  const arg = message.slice(command.length).trim()
  if (!env.EVENT_WELCOME) { await send(chatId, "Event service unavailable."); return true }
  let result
  switch (command) {
    case "/event": {
      const s = await eventCall(env,"status")
      await send(chatId, `🐾 Ruff Events\n${s.title}\n${EVENT_URL}\n\n📅 ${displayDate(s.eventDate)}\n🎛️ ${partyStatuses[s.partyStatus]} • RSVPs ${s.rsvpOpen?"open":"closed"}\n👥 ${s.confirmed} confirmed • ${s.waitlisted} waitlisted\n📊 ${s.visits} link visits`, eventMenu())
      return true
    }
    case "/event_status": {
      const s = await eventCall(env, "summary")
      const excerpt = Array.from(s.message).slice(0,600).join("")
      await send(chatId, `${s.title}\n${EVENT_URL}\n\nLink visits: ${s.visits}\nConfirmed attendees (including Ruff): ${s.confirmed}\nWaitlisted: ${s.waitlisted}\nGuests checked in: ${s.checkedIn}\nCapacity: ${s.capacity ?? "No limit"}${s.rolePreferencesEnabled?"\n"+s.roleCapacitySummary:""}\nParty: ${partyStatuses[s.partyStatus]}\nRSVPs: ${s.rsvpOpen ? "Open" : "Closed"}\nLocation: ${s.location || "Not set"}\nAddress: ${s.address || "Not set"}\nRoom: ${s.room || "TBD"} (${s.roomReleased ? "visible" : "hidden"})\nHost SMS number: ${s.hostPhone||"Not set"}${s.hostPhone?` (${s.roomReleased?"visible to confirmed guests":"hidden"})`:""}\nMap: ${s.pin ? `${s.pin.lat}, ${s.pin.lon}` : "Not set"}\nDate: ${displayDate(s.eventDate)}\nTime: ${scheduleLabel(s.schedule)} | ${s.timezone}\nWelcome text: ${excerpt || "Blank"}${excerpt.length < s.message.length ? "… (full text on welcome page)" : ""}`, eventMenu())
      return true
    }
    case "/event_day": return sendEventDay(env,send,chatId)
    case "/event_artwork": return sendArtworkMenu(env,send,chatId)
    case "/event_summary": return sendEventSummary(env,send,chatId)
    case "/event_party": case "/event_rsvp": return sendControls(env,send,chatId)
    case "/event_room_visibility": {
      const s=await eventCall(env,"status")
      await send(chatId,roomVisibilityText(s),roomMenu(s)); return true
    }
    case "/event_title": case "/event_capacity": case "/event_contact": case "/event_phone": case "/event_arrival": case "/event_announcement": case "/event_expectations": case "/event_timezone": {
      const draft=await eventCall(env,"field_start",{kind:command.slice(7)})
      return sendFieldDraft(send,chatId,arg?await eventCall(env,"field_enter",{token:draft.token,value:arg}):draft)
    }
    case "/event_archive": return sendAdminPrompt(env,send,chatId,"archive")
    case "/event_archives": {
      const records=await eventCall(env,"archives")
      if (!records.length) await send(chatId,"No archived events yet.",eventMenu())
      else {
        let page="Archived event statistics (latest 20)\n"
        for (const r of records) { const line=`\n${r.title || "Welcome"}\n${displayDate(r.eventDate)} | ${r.location || "Venue not set"}\nArchived ${r.archivedAt.slice(0,10)} | Visits ${r.visits} | Confirmed ${r.confirmed} | Waitlisted ${r.waitlisted} | Checked in ${r.checkedIn}${r.metrics ? ` | Guest cancellations ${r.metrics.guestCanceled} | Owner removals ${r.metrics.ownerRemoved}` : ""}\n`; if(page.length+line.length>3500){await send(chatId,page);page="Archived events (continued)\n"} page+=line }
        await send(chatId,page,eventMenu())
      }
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
      if (!result.error) { await send(chatId, `Location saved. ${pin ? `Map pin: ${pin.lat}, ${pin.lon}. Please verify it on the page; /event_pin can adjust it.` : "Address saved, but no map pin was found. Use /event_pin latitude longitude."}\n${EVENT_URL}`,roomMenu(result)); return true }
      break
    }
    case "/event_cancel": {
      const fieldCanceled = await eventCall(env,"field_cancel")
      const canceled = await eventCall(env, "draft_cancel")
      await send(chatId, canceled?.canceled || fieldCanceled?.canceled ? "Event edit canceled. Published details are unchanged." : "No active event edit.", eventMenu())
      return true
    }
    case "/event_room": case "/event_message":
      if (!arg) return sendFieldDraft(send,chatId,await eventCall(env,"field_start",{kind:command.slice(7)}))
      result = await eventCall(env, command.slice(7), { value: arg === "-" ? "" : arg }); if(command==="/event_room" && !result.error){await send(chatId,result.room?"Room saved. Release it to display it on the welcome page.":"Room set to TBD.",roomMenu(result));return true} break
    case "/event_clear_location":
      return sendAdminPrompt(env,send,chatId,"clear_location")
    case "/event_time": case "/event_times": { const draft=await eventCall(env,"field_start",{kind:"times"}); return sendFieldDraft(send,chatId,arg?await eventCall(env,"field_enter",{token:draft.token,value:arg}):draft) }
    case "/event_date": {
      const draft = await eventCall(env,"field_start",{kind:"date"})
      return sendFieldDraft(send,chatId,arg ? await eventCall(env,"field_enter",{token:draft.token,value:arg}) : draft)
    }
    case "/event_clear_times": return sendAdminPrompt(env,send,chatId,"clear_times")
    case "/event_pin": {
      if (!arg) return sendFieldDraft(send,chatId,await eventCall(env,"field_start",{kind:"pin"}))
      const parts = arg.split(/\s+/)
      if (parts.length !== 2 || !parts.every(Boolean)) { await send(chatId, "Use: /event_pin latitude longitude"); return true }
      result = await eventCall(env, "pin", { lat: Number(parts[0]), lon: Number(parts[1]) }); break
    }
    case "/event_clear_waitlist": {
      const draft=await eventCall(env,"field_start",{kind:"clear_waitlist"})
      return sendFieldDraft(send,chatId,arg&&draft.phase==="input"?await eventCall(env,"field_enter",{token:draft.token,value:arg}):draft)
    }
    case "/event_guests": return sendGuestPage(env, send, chatId)
    case "/event_preferences": return sendPreferenceBreakdown(env,send,chatId)
    case "/event_group": return sendGroupPage(env,send,chatId)
    case "/event_remove":
      if (!arg) return sendGuestPage(env, send, chatId)
      if (!/^\d+$/.test(arg)) { await send(chatId, "Use /event_remove ID from /event_guests."); return true }
      { const s=await eventCall(env,"owner"), guest=numberedRoster(s)[Number(arg)-1]; if(!guest){await send(chatId,"Guest not found.");return true} return sendAdminPrompt(env,send,chatId,"remove",guest.id) }
    case "/event_clear_guests": return sendAdminPrompt(env, send, chatId, "clear_guests")
    case "/event_clear_visits": return sendAdminPrompt(env, send, chatId, "clear_visits")
    case "/event_add":
      if (!arg) return sendFieldDraft(send,chatId,await eventCall(env,"field_start",{kind:"add"}))
      result = await eventCall(env, "rsvp", { name: arg }); break
    default: await send(chatId, "Use /event for event commands."); return true
  }
  await send(chatId, result.error || `Event updated.\n${EVENT_URL}`)
  return true
}
