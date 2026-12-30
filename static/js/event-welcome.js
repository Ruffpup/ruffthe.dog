const api = document.body.dataset.eventApi;
const eventUrl = document.body.dataset.eventUrl || new URL("/ruffevents/",location.origin).href;
const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat();
let visitId;
try { visitId = sessionStorage.getItem(api); if (!visitId) { visitId = crypto.randomUUID(); sessionStorage.setItem(api, visitId); } } catch { visitId = crypto.randomUUID(); }
const legacyReceiptKey = `${api}:rsvp`, receiptsKey = `${api}:rsvps`;
const maxReceipts = 32;
const validReceipt = value => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
let receipts = [], records = [], latest, busy = false, refreshing = false, addingGuest = false, editingReceipt = null, storageAvailable = true;
let registrationSignature;
let volunteerSelected=new Set(), volunteerWant=false, editingVolunteerIds=[];
function resetVolunteerForm(){volunteerSelected.clear();volunteerWant=false;editingVolunteerIds=[];}
function renderVolunteerOptions(){
  const v=latest?.volunteers,field=$("volunteer-field"),opt=$("volunteer-opt-in"),list=$("volunteer-positions");
  field.hidden=!v?.enabled;
  if(!v?.enabled)return;
  const own=editingReceipt?editingVolunteerIds:[];
  const waiting=editingReceipt?records.find(r=>r.receipt===editingReceipt)?.attendance==="waitlisted":latest.atCapacity;
  const unavailable=waiting||(!v.remaining&&!own.length)||!v.positions.some(p=>p.remaining||own.includes(p.id));
  if(unavailable){volunteerWant=false;volunteerSelected.clear();}
  for(const id of volunteerSelected)if(!v.positions.some(p=>p.id===id&&(p.remaining||own.includes(id))))volunteerSelected.delete(id);
  opt.checked=volunteerWant;opt.disabled=Boolean(unavailable);
  $("volunteer-options").hidden=!volunteerWant;
  $("volunteer-availability").textContent=waiting?"Volunteer signup is available to confirmed attendees.":unavailable?"All volunteer slots are filled. You can still RSVP.":v.remaining===0?"All slots filled; you can edit your existing choices.":`${v.remaining} volunteer spot${v.remaining===1?"":"s"} remaining overall.`;
  list.replaceChildren();
  for(const p of v.positions){
    const label=document.createElement("label"),input=document.createElement("input");
    label.className="role-option";input.type="checkbox";input.checked=volunteerSelected.has(p.id);
    input.disabled=!p.remaining&&!own.includes(p.id);
    input.addEventListener("change",()=>{if(input.checked)volunteerSelected.add(p.id);else volunteerSelected.delete(p.id);});
    label.append(input,document.createTextNode(`${p.name} — ${p.remaining?p.remaining+" available":own.includes(p.id)?"Your reserved slot":"Full"}`));list.append(label);
  }
}
$("volunteer-opt-in").addEventListener("change",()=>{volunteerWant=$("volunteer-opt-in").checked;if(!volunteerWant)volunteerSelected.clear();renderVolunteerOptions();});

function readReceipts() {
  try {
    const raw = localStorage.getItem(receiptsKey);
    let saved;
    try { saved = JSON.parse(raw || "[]"); } catch { saved = []; }
    const legacy = localStorage.getItem(legacyReceiptKey);
    return [...new Set([...(Array.isArray(saved) ? saved : []),legacy].filter(validReceipt).map(r=>r.toLowerCase()))].slice(0,maxReceipts);
  } catch { storageAvailable = false; return null; }
}
function updateReceipts(add = [], remove = []) {
  const current = storageAvailable ? readReceipts() ?? receipts : receipts;
  receipts = [...new Set([...current,...add])].filter(r=>!remove.includes(r));
  try {
    localStorage.setItem(receiptsKey,JSON.stringify(receipts));
    localStorage.removeItem(legacyReceiptKey);
    storageAvailable = true;
  } catch { storageAvailable = false; }
}
receipts = readReceipts() ?? [];
const validGroupInvite = url => typeof url === "string" && /^https:\/\/t\.me\/(?:\+|joinchat\/)[A-Za-z0-9_-]+$/.test(url);
const groupDestination = url => url;
function renderRegistrationList() {
  const list = $("registered-guests");
  const signature = JSON.stringify([latest?.partyStatus,records.map(r=>[r.receipt,r.name,r.attendance,r.groupJoinStatus,r.groupInvite,r.volunteerNames])]);
  if (registrationSignature !== signature) {
    list.replaceChildren();
    for (const record of records) {
      const item = document.createElement("li");
      item.className = "registration";
      const info = document.createElement("div"), name = document.createElement("strong"), status = document.createElement("small");
      name.textContent = record.name;
      status.textContent = record.attendance === "confirmed" ? "Confirmed" : "Waitlisted — check back for updates";
      status.className = record.attendance === "confirmed" ? "registration-confirmed" : "muted";
      info.append(name,status);
      if(record.volunteerNames?.length){const roles=document.createElement("small");roles.textContent="Volunteering: "+record.volunteerNames.join(", ");info.append(roles);}
      if (record.groupJoinStatus === "available") {
        const join=document.createElement("button");join.type="button";join.textContent="Join Telegram group chat";join.className="group-join-link";
        join.setAttribute("aria-label",`Join Telegram group chat for ${record.name}`);
        join.addEventListener("click",()=>joinGroup(record));info.append(join);
      } else if (record.groupJoinStatus) {
        const joinStatus=document.createElement("small");
        joinStatus.textContent=({needs_username:"To join the Telegram group, contact the host with your Telegram username.",awaiting:"Open Telegram using this guest's own account.",pending:"Telegram group chat: awaiting host approval",processing:"Telegram group chat: awaiting host approval",approved:"Telegram group chat: approved",denied:"Telegram group chat: request denied"})[record.groupJoinStatus] || "";
        info.append(joinStatus);
        if(record.groupJoinStatus === "awaiting" && validGroupInvite(record.groupInvite)){
          const link=document.createElement("a");link.href=groupDestination(record.groupInvite);link.target="_blank";link.rel="noopener noreferrer";link.textContent="Join Telegram group chat";link.className="group-join-link";info.append(link);
        }
      }
      const cancel = document.createElement("button");
      cancel.type = "button"; cancel.className = "cancel-guest";
      cancel.textContent = "Cancel RSVP";
      cancel.setAttribute("aria-label",`Cancel RSVP for ${record.name}`);
      cancel.addEventListener("click",()=>cancelRegistrations([record.receipt],`Cancel the RSVP for ${record.name}? Their spot may be offered to another guest.`));
      const actions=document.createElement("div");actions.className="registration-actions";
      if(latest?.partyStatus!=="ended"){
        const edit=document.createElement("button");edit.type="button";edit.textContent="Edit RSVP";edit.className="cancel-guest";
        edit.setAttribute("aria-label",`Edit RSVP for ${record.name}`);edit.addEventListener("click",()=>editRegistration(record));actions.append(edit);
      }
      actions.append(cancel);item.append(info,actions);
      list.append(item);
    }
    registrationSignature = signature;
  }
  for (const button of list.querySelectorAll("button")) button.disabled = busy || refreshing;
}
async function editRegistration(record){
  if(busy||refreshing)return;
  busy=true;renderAttendance();
  try{
    const result=await request({action:"attendance_edit_details",receipt:record.receipt}),details=result.editDetails;
    if(!details||typeof details.name!=="string"||!Array.isArray(details.rolePreferences))throw new Error("Could not load RSVP details.");
    editingReceipt=record.receipt;addingGuest=false;
    $("rsvp-form").reset();resetVolunteerForm();$("guest-name").value=details.name;$("guest-telegram").value=details.telegram||"";
    editingVolunteerIds=details.volunteerPositions||[];volunteerSelected=new Set(editingVolunteerIds);volunteerWant=Boolean(editingVolunteerIds.length);
    for(const checkbox of $("rsvp-form").querySelectorAll('input[name="rolePreferences"]'))checkbox.checked=details.rolePreferences.includes(checkbox.value);
    $("rsvp-status").textContent="";render(result);$("guest-name").focus();
  }catch(error){$("rsvp-status").textContent=error.message||"Unable to edit this RSVP.";}
  finally{busy=false;renderAttendance();}
}
async function joinGroup(record) {
  if(busy || refreshing)return;
  busy=true;renderAttendance();
  try {
    const result=await request({action:"attendance_group_opt_in",receipt:record.receipt});
    const guest=result.attendanceRecords?.[0];
    if(!guest || guest.attendance!=="confirmed")throw new Error("Unable to join the Telegram group chat.");
    records=records.map(r=>r.receipt===record.receipt?{...guest,receipt:r.receipt}:r);
    render(result);
    if(guest.groupJoinStatus==="awaiting" && validGroupInvite(guest.groupInvite))window.location.assign(groupDestination(guest.groupInvite));
  }catch(error){$("rsvp-status").textContent=error.message || "Unable to join. Please try again.";}
  finally{busy=false;renderAttendance();void refresh();}
}
function renderAttendance() {
  if (!latest) return;
  const registered = records.length > 0;
  const closed = latest.rsvpOpen === false;
  const full = receipts.length >= maxReceipts;
  if(editingReceipt&&(!records.some(r=>r.receipt===editingReceipt)||latest.partyStatus==="ended")){editingReceipt=null;$("rsvp-form").reset();resetVolunteerForm();}
  const editing=Boolean(editingReceipt);
  $("rsvp-form").hidden = !editing&&((registered && !addingGuest) || closed || full);
  $("rsvp-button").disabled = busy || refreshing || (!editing&&(closed||full));
  $("rsvp-button").textContent = editing?"Save RSVP changes":latest.atCapacity ? (registered ? "Add them to the waitlist" : "Join the waitlist") : registered ? "Count them in" : "Count me in";
  showText("editing-guest",editing?`Editing RSVP for ${records.find(r=>r.receipt===editingReceipt)?.name||"guest"}`:"");
  showText("rsvp-availability", closed ? "RSVPs are closed." : full ? "This browser has reached its registration limit. Contact the host for assistance." : latest.atCapacity ? "The party is at capacity. You can join the waitlist and check back for an opening." : "");
  $("registration-manager").hidden = !registered;
  // Guard the new element during rollout if an older HTML template is cached.
  if($("waitlist-help"))showText("waitlist-help",records.some(r=>r.attendance==="waitlisted")&&latest.partyStatus!=="ended"?"Waitlisted guests are not yet confirmed. Bookmark this page and check back regularly, especially on the day of the event, using this same browser. Please wait until your RSVP says Confirmed before attending.":"");
  $("register-another").hidden = closed || full || addingGuest || editing;
  $("register-another").disabled = busy || refreshing;
  $("cancel-all-rsvps").hidden = records.length < 2;
  $("cancel-all-rsvps").disabled = busy || refreshing;
  $("cancel-add-guest").hidden = !registered || !(addingGuest||editing);
  $("cancel-add-guest").textContent=editing?"Cancel editing":"Cancel adding a guest";
  $("cancel-add-guest").disabled = busy || refreshing;
  $("receipt-help").hidden = !registered;
  $("storage-warning").hidden = storageAvailable;
  renderVolunteerOptions();
  renderRegistrationList();
}
async function request(data) {
  const response = await fetch(api, { cache: "no-store", ...(data ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) } : {}) });
  const result = await response.json();
  if (!response.ok || result.error) {
    const error = new Error(result.error || "Event service unavailable.");
    error.status = response.status;
    throw error;
  }
  return result;
}
function renderArrivalInstructions(note){
  const container=$("arrival-instructions"),content=$("arrival-instructions-text");if(!container||!content)return;
  showMultiline("arrival-instructions-text",note);
  container.hidden=content.hidden;
}
function renderArrivalContact(phone){
  const container=$("arrival-contact"),link=$("host-sms");if(!container||!link)return;
  const valid=typeof phone==="string"&&/^\+[1-9]\d{7,14}$/.test(phone);
  container.hidden=!valid;
  if(valid){link.href=`sms:${phone}`;link.textContent=`Text Ruff (${phone})`;}
  else {link.removeAttribute("href");link.textContent="Text Ruff";}
}
function showText(id, value) { const el = $(id); el.textContent = value || ""; el.hidden = !value; }
// Use real break elements as well as pre-wrap styling, so pasted paragraphs remain distinct.
function showMultiline(id,value) {
  const el=$(id),normalized=typeof value==="string"?value.replace(/\r\n?|\u2028/g,"\n").replace(/\u2029/g,"\n\n"):"";
  el.replaceChildren();
  const lines=normalized.split("\n");
  lines.forEach((line,i)=>{if(i)el.append(document.createElement("br"));el.append(document.createTextNode(line));});
  el.hidden=!normalized.trim();
}
const validMinute = minute => Number.isInteger(minute) && minute >= 0 && minute < 1440;
const formatTime = minute => `${Math.floor(minute / 60) % 12 || 12}:${String(minute % 60).padStart(2,"0")} ${minute < 720 ? "AM" : "PM"}`;
function renderSchedule(schedule, eventDate,timezone,ended) {
  const valid = schedule && validMinute(schedule.start) && (schedule.end === null || validMinute(schedule.end));
  const date = typeof eventDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? new Date(`${eventDate}T00:00:00Z`) : null;
  const dateValid = date && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === eventDate;
  const dateLabel = dateValid ? new Intl.DateTimeFormat("en-US",{dateStyle:"full",timeZone:"UTC"}).format(date) : "";
  showText("event-date", dateLabel || "Date: TBD");
  $("return-date").textContent = dateLabel ? `on ${dateLabel}` : "on the day of the event";
  $("event-time").hidden = false;
  $("time-grid").hidden = false;
  $("event-timezone").hidden = !valid;
  $("event-timezone").textContent=`Venue local time (${timezone||"America/New_York"})`;
  $("add-to-calendar").hidden=!dateValid||ended;
  $("add-to-calendar").href=`${api}?calendar=1`;
  $("event-start").textContent = valid ? formatTime(schedule.start) : "TBD";
  $("event-end").textContent = !valid || schedule.endTbd ? "TBD" : schedule.end === null ? "Until we finish" : formatTime(schedule.end) + (schedule.end < schedule.start ? " (next day)" : "");
}
let mapInstance, locationMarker, lastPin;
function renderMap(pin, venue) {
  const container = $("location-map");
  if (!pin || !Number.isFinite(pin.lat) || !Number.isFinite(pin.lon)) {
    if (mapInstance) mapInstance.remove();
    mapInstance = locationMarker = lastPin = undefined;
    container.hidden = true;
    showText("map-status", "");
    return;
  }
  if (!window.L) {
    container.hidden = true;
    showText("map-status", "Map unavailable. Use Get directions below.");
    return;
  }
  const coords = [pin.lat, pin.lon], pinKey = coords.join(",");
  try {
    if (!mapInstance) {
      container.hidden = false;
      mapInstance = L.map(container, { scrollWheelZoom: false }).setView(coords, 16);
      const icon = L.divIcon({ className: "beacon-paw-pin", html: '<span class="beacon-paw-print" aria-hidden="true"></span>', iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -15] });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        // Identify the site to the tile service without sharing the private page path.
        referrerPolicy: "origin",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).on("tileerror", () => showText("map-status", "Map tiles unavailable. Use Get directions below.")).on("load", () => showText("map-status", "")).addTo(mapInstance);
      locationMarker = L.marker(coords, { icon, alt: "Event location", title: "Event location" }).addTo(mapInstance);
    } else if (lastPin !== pinKey) {
      locationMarker.setLatLng(coords);
      mapInstance.setView(coords, 16);
    }
    lastPin = pinKey;
    const popup = document.createElement("span");
    popup.textContent = venue || "Event location";
    locationMarker.bindPopup(popup);
  } catch {
    if (mapInstance) mapInstance.remove();
    mapInstance = locationMarker = lastPin = undefined;
    container.hidden = true;
    showText("map-status", "Map unavailable. Use Get directions below.");
  }
}
function render(s) {
  $("role-field").hidden = s.rolePreferencesEnabled === false;
  $("role-field").disabled = s.rolePreferencesEnabled === false;
  latest = s;
  const title = typeof s.title === "string" && s.title.trim() ? s.title : "Welcome";
  $("event-title").textContent = title;
  document.title = `${title} | Ruff the Dog`;
  const artwork=$("event-artwork");
  if(artwork){
    const version=validReceipt(s.artworkVersion)?s.artworkVersion:null;
    if(version){
      const src=`${api}/artwork?v=${encodeURIComponent(version)}`;
      if(artwork.getAttribute("src")!==src){artwork.hidden=true;artwork.onload=()=>{if(artwork.getAttribute("src")===src)artwork.hidden=false;};artwork.onerror=()=>{artwork.hidden=true;};artwork.src=src;}
      artwork.alt=`${title} event artwork`;
    }else{artwork.hidden=true;artwork.removeAttribute("src");}
  }
  if($("announcement-card")){$("announcement-card").hidden=!s.announcement;showMultiline("event-announcement",s.announcement);}
  showText("party-status", ({preparing:"Party in preparation",open:"Party open for arrivals",full:"Party at capacity",ended:"Party has ended"})[s.partyStatus] || "");
  $("bookmark-reminder").hidden = s.partyStatus === "ended";
  $("guest-count").textContent = fmt.format(s.confirmed);
  showMultiline("welcome-message", s.message);
  renderSchedule(s.schedule,s.eventDate,s.timezone,s.partyStatus==="ended");
  showText("location-name", s.location);
  showText("location-address", s.address);
  showText("location-room", s.room ? `Room: ${s.room}` : !s.roomReleased && s.partyStatus !== "ended" ? "Room: TBD" : "");
  renderArrivalInstructions(s.room&&s.roomReleased&&s.partyStatus!=="ended"?s.arrival:"");
  renderArrivalContact(s.room&&s.roomReleased&&s.partyStatus!=="ended"?s.hostPhone:"");
  $("room-pending").hidden = Boolean(s.room || s.partyStatus === "ended");
  showMultiline("expectations-text",s.expectations);
  $("expectations").hidden = !s.expectations;
  const contact = typeof s.contact === "string" && /^@[a-z0-9_]{1,32}$/i.test(s.contact);
  $("contact-section").hidden = !contact;
  if (contact) $("host-contact").href = `https://t.me/${s.contact.slice(1)}`;
  $("location-unset").hidden = Boolean(s.location || s.address || s.room || s.pin);
  const directions = $("directions");
  renderMap(s.pin, s.location);
  const destination = s.pin ? `${s.pin.lat},${s.pin.lon}` : s.address;
  directions.hidden = !destination;
  if (destination) directions.href = `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", destination })}`;
  $("load-status").hidden = true;
  renderAttendance();
}
let recorded = false;
async function refresh() {
  if (busy || refreshing) return;
  refreshing = true;
  renderAttendance();
  try {
    if (!recorded) { render(await request({ action: "visit", id: visitId })); recorded = true; }
    if (storageAvailable) receipts = readReceipts() ?? receipts;
    if (receipts.length) {
      const keys = [...receipts];
      const result = await request({action:"attendance_group_status",receipts:keys});
      if (!Array.isArray(result.attendanceRecords) || result.attendanceRecords.length !== keys.length ||
          result.attendanceRecords.some(record=>!record || !["none","confirmed","waitlisted"].includes(record.attendance) || (record.attendance !== "none" && typeof record.name !== "string"))) throw new Error("Unable to verify registrations.");
      const pastWaiting=new Set(records.filter(r=>r.attendance==="waitlisted").map(r=>r.receipt));
      records = result.attendanceRecords.flatMap((record,i)=>record.attendance === "none" ? [] : [{...record,receipt:keys[i]}]);
      if(records.some(r=>r.attendance==="confirmed"&&pastWaiting.has(r.receipt))){$("rsvp-status").textContent=records.filter(r=>r.attendance==="confirmed"&&pastWaiting.has(r.receipt)).map(r=>r.name).join(", ")+" — now confirmed!";}
      updateReceipts([],keys.filter((_,i)=>result.attendanceRecords[i].attendance === "none"));
      render(result);
    } else {
      records = [];
      render(await request());
    }
  } catch { showText("location-room", ""); renderArrivalContact(""); renderArrivalInstructions(""); $("load-status").textContent = "Event details unavailable. Retrying shortly."; $("load-status").hidden = false; }
  finally {refreshing=false;renderAttendance();}
}
const telegramInput = $("guest-telegram");
$("copy-event-link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(eventUrl);
    $("copy-link-status").textContent = "Event link copied. Save it somewhere private.";
  } catch {
    $("copy-link-status").textContent = "Copy the URL from your address bar or use your browser's bookmark option.";
  }
});
$("rsvp-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (busy || refreshing) return;
  if (storageAvailable) receipts = readReceipts() ?? receipts;
  const name = $("guest-name").value.trim();
  const rolePreferences = Array.from($("rsvp-form").querySelectorAll('input[name="rolePreferences"]:checked'), input => input.value);
  const volunteerPositions=latest?.volunteers?.enabled?(volunteerWant?[...volunteerSelected]:[]):undefined;
  if(latest?.volunteers?.enabled&&volunteerWant&&!volunteerPositions.length){$("rsvp-status").textContent="Choose a volunteer position or uncheck the volunteer option.";return;}
  if(editingReceipt){
    const receipt=editingReceipt;busy=true;renderAttendance();
    try{
      const result=await request({action:"attendance_edit",receipt,name,telegram:telegramInput.value.trim(),rolePreferences,volunteerPositions}),guest=result.attendanceRecords?.[0];
      if(!guest||!["confirmed","waitlisted"].includes(guest.attendance))throw new Error("Unable to verify your changes.");
      records=records.map(r=>r.receipt===receipt?{...guest,receipt}:r);
      editingReceipt=null;$("rsvp-form").reset();resetVolunteerForm();$("rsvp-status").textContent=`${guest.name}'s RSVP has been updated.`;render(result);
    }catch(error){$("rsvp-status").textContent=error.message||"Unable to save changes.";}
    finally{busy=false;renderAttendance();void refresh();}
    return;
  }
  if (receipts.length >= maxReceipts) { renderAttendance(); return; }
  // Persist a unique receipt before sending. Even if the network response is lost,
  // the next refresh can recover the guest's registration from that receipt.
  const receipt = crypto.randomUUID();
  updateReceipts([receipt]);
  busy = true; renderAttendance();
  try {
    const result = await request({ action: "rsvp", receipt, name, telegram: telegramInput.value.trim(), rolePreferences, volunteerPositions });
    if (result.attendance === "host") {
      updateReceipts([],[receipt]);
      $("rsvp-status").textContent = "Ruff is already included as host.";
    } else if (["confirmed","waitlisted"].includes(result.attendance)) {
      records.push({receipt,name,attendance:result.attendance});
      $("rsvp-status").textContent = result.attendance === "confirmed" ? `${name} is confirmed!` : `${name} is on the waitlist, not yet confirmed. Bookmark this page and check back regularly for updates.`;
    } else throw new Error("Unable to verify the new registration.");
    addingGuest = false;
    render(result);
    $("rsvp-form").reset();resetVolunteerForm();
  } catch (error) {
    if (error.status === 400) updateReceipts([],[receipt]);
    $("rsvp-status").textContent = error.message || "Unable to confirm. Try again.";
  } finally { busy = false; renderAttendance(); void refresh(); }
});
$("register-another").addEventListener("click",()=>{
  editingReceipt=null;
  addingGuest = true;
  $("rsvp-status").textContent = "";
  $("rsvp-form").reset();resetVolunteerForm();
  renderAttendance();
  $("guest-name").focus();
});
$("cancel-add-guest").addEventListener("click",()=>{
  editingReceipt=null;
  addingGuest = false;
  $("rsvp-form").reset();resetVolunteerForm();
  renderAttendance();
});
async function cancelRegistrations(keys, prompt) {
  if (busy || refreshing || !keys.length || !window.confirm(prompt)) return;
  busy = true; renderAttendance();
  try {
    const result = await request({action:"attendance_group_cancel",receipts:keys,crewReceipts:records.map(record=>record.receipt)});
    if (!Array.isArray(result.attendanceRecords) || result.attendanceRecords.length !== keys.length || result.attendanceRecords.some(record=>record?.attendance !== "none")) throw new Error("Unable to verify cancellations.");
    updateReceipts([],keys);
    records = records.filter(record=>!keys.includes(record.receipt));
    $("rsvp-status").textContent = keys.length === 1 ? "RSVP canceled." : "All selected RSVPs have been canceled.";
    render(result);
  }
  catch(error) { $("rsvp-status").textContent = error.message || "Unable to cancel. Try again."; }
  finally {busy = false; renderAttendance(); void refresh();}
}
$("cancel-all-rsvps").addEventListener("click",()=>{
  const keys = records.map(record=>record.receipt);
  void cancelRegistrations(keys,`Cancel all ${keys.length} RSVPs made in this browser? Their spots may be offered to other guests.`);
});
window.addEventListener("storage", event=>{ if (event.key === receiptsKey || event.key === legacyReceiptKey) void refresh(); });
refresh();
setInterval(refresh, 30000);
