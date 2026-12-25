const api = document.body.dataset.eventApi;
const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat();
let visitId;
try { visitId = sessionStorage.getItem(api); if (!visitId) { visitId = crypto.randomUUID(); sessionStorage.setItem(api, visitId); } } catch { visitId = crypto.randomUUID(); }
const receiptKey = `${api}:rsvp`;
let receipt, attendance = "none", latest, busy = false, refreshing = false;
try { receipt = localStorage.getItem(receiptKey) || null; } catch { receipt = null; }
function ensureReceipt() { if (!receipt) { receipt = crypto.randomUUID(); try { localStorage.setItem(receiptKey,receipt); } catch {} } return receipt; }
function renderAttendance() {
  if (!latest) return;
  const registered = attendance === "confirmed" || attendance === "waitlisted";
  const closed = latest.rsvpOpen === false;
  $("rsvp-form").hidden = registered || closed;
  $("rsvp-button").disabled = busy || refreshing || closed;
  $("rsvp-button").textContent = latest.atCapacity ? "Join the waitlist" : "Count me in";
  showText("rsvp-availability", closed ? "RSVPs are closed." : latest.atCapacity && !registered ? "The party is at capacity. You can join the waitlist and check back for an opening." : "");
  showText("attendance-status", attendance === "confirmed" ? "You're confirmed! See you there." : attendance === "waitlisted" ? "You're on the waitlist. Check back here for updates; if a space opens, you'll be confirmed automatically." : attendance === "host" ? "Ruff is already included as host." : "");
  $("cancel-rsvp").hidden = !registered;
  $("cancel-rsvp").disabled = busy || refreshing;
  $("receipt-help").hidden = !registered;
}
async function request(data) {
  const response = await fetch(api, { cache: "no-store", ...(data ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) } : {}) });
  const result = await response.json();
  if (!response.ok || result.error) throw new Error(result.error || "Event service unavailable.");
  return result;
}
function showText(id, value) { const el = $(id); el.textContent = value || ""; el.hidden = !value; }
const validMinute = minute => Number.isInteger(minute) && minute >= 0 && minute < 1440;
const formatTime = minute => `${Math.floor(minute / 60) % 12 || 12}:${String(minute % 60).padStart(2,"0")} ${minute < 720 ? "AM" : "PM"}`;
function renderSchedule(schedule, eventDate) {
  const valid = schedule && validMinute(schedule.start) && (schedule.end === null || validMinute(schedule.end));
  const date = typeof eventDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? new Date(`${eventDate}T00:00:00Z`) : null;
  const dateValid = date && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === eventDate;
  const dateLabel = dateValid ? new Intl.DateTimeFormat("en-US",{dateStyle:"full",timeZone:"UTC"}).format(date) : "";
  showText("event-date", dateLabel);
  $("return-date").textContent = dateLabel ? `on ${dateLabel}` : "on the day of the event";
  $("event-time").hidden = !valid && !dateValid;
  $("time-grid").hidden = !valid;
  $("event-timezone").hidden = !valid;
  if (!valid) return;
  $("event-start").textContent = formatTime(schedule.start);
  $("event-end").textContent = schedule.end === null ? "Until we finish" : formatTime(schedule.end) + (schedule.end < schedule.start ? " (next day)" : "");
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
  latest = s;
  const title = typeof s.title === "string" && s.title.trim() ? s.title : "Welcome";
  $("event-title").textContent = title;
  document.title = `${title} | Ruff the Dog`;
  if (s.attendance) attendance = s.attendance;
  showText("party-status", ({preparing:"Party in preparation",open:"Party open for arrivals",full:"Party at capacity",ended:"Party has ended"})[s.partyStatus] || "");
  $("bookmark-reminder").hidden = s.partyStatus === "ended";
  $("guest-count").textContent = fmt.format(s.confirmed);
  showText("welcome-message", s.message);
  renderSchedule(s.schedule,s.eventDate);
  showText("location-name", s.location);
  showText("location-address", s.address);
  showText("location-room", s.room ? `Room: ${s.room}` : "");
  $("room-pending").hidden = Boolean(s.room || !(s.location || s.address) || s.partyStatus === "ended");
  showText("expectations-text",s.expectations);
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
    if (receipt) render(await request({action:"attendance_status",receipt}));
    else render(await request());
  } catch { $("load-status").textContent = "Event details unavailable. Retrying shortly."; $("load-status").hidden = false; }
  finally {refreshing=false;renderAttendance();}
}
const telegramInput = $("guest-telegram"), groupInput = $("guest-group");
function syncGroupOptIn() {
  groupInput.disabled = !telegramInput.value.trim() || !telegramInput.validity.valid;
  if (groupInput.disabled) groupInput.checked = false;
}
telegramInput.addEventListener("input", syncGroupOptIn);
syncGroupOptIn();
$("copy-event-link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText("https://ruffthe.dog/ruffparty/");
    $("copy-link-status").textContent = "Event link copied. Save it somewhere private.";
  } catch {
    $("copy-link-status").textContent = "Copy the URL from your address bar or use your browser's bookmark option.";
  }
});
$("rsvp-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (busy || refreshing) return;
  const name = $("guest-name").value.trim();
  const rolePreferences = Array.from($("rsvp-form").querySelectorAll('input[name="rolePreferences"]:checked'), input => input.value);
  busy = true; renderAttendance();
  try {
    render(await request({ action: "rsvp", receipt:ensureReceipt(), name, telegram: telegramInput.value.trim(), groupOptIn: !groupInput.disabled && groupInput.checked, rolePreferences }));
    $("rsvp-status").textContent = "";
    $("rsvp-form").reset();
    syncGroupOptIn();
  } catch (error) { $("rsvp-status").textContent = error.message || "Unable to confirm. Try again."; }
  finally { busy = false; renderAttendance(); }
});
$("cancel-rsvp").addEventListener("click", async () => {
  if (!receipt || !window.confirm("Cancel your RSVP? Your spot may be offered to another guest.")) return;
  busy = true; renderAttendance();
  try { render(await request({action:"attendance_cancel",receipt})); $("rsvp-status").textContent = "Your RSVP has been canceled."; }
  catch(error) { $("rsvp-status").textContent = error.message || "Unable to cancel. Try again."; }
  finally {busy = false; renderAttendance();}
});
refresh();
setInterval(refresh, 30000);
