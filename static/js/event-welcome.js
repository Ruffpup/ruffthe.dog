const api = document.body.dataset.eventApi;
const $ = id => document.getElementById(id);
const fmt = new Intl.NumberFormat();
let visitId;
try { visitId = sessionStorage.getItem(api); if (!visitId) { visitId = crypto.randomUUID(); sessionStorage.setItem(api, visitId); } } catch { visitId = crypto.randomUUID(); }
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
  showText("event-date", dateValid ? new Intl.DateTimeFormat("en-US",{dateStyle:"full",timeZone:"UTC"}).format(date) : "");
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
  $("visit-count").textContent = fmt.format(s.visits);
  $("guest-count").textContent = fmt.format(s.confirmed);
  showText("welcome-message", s.message);
  renderSchedule(s.schedule,s.eventDate);
  showText("location-name", s.location);
  showText("location-address", s.address);
  showText("location-room", s.room ? `Room: ${s.room}` : "");
  $("location-unset").hidden = Boolean(s.location || s.address || s.room || s.pin);
  const directions = $("directions");
  renderMap(s.pin, s.location);
  const destination = s.pin ? `${s.pin.lat},${s.pin.lon}` : s.address;
  directions.hidden = !destination;
  if (destination) directions.href = `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", destination })}`;
  $("load-status").hidden = true;
}
let recorded = false;
async function refresh() {
  try {
    render(await request(recorded ? undefined : { action: "visit", id: visitId }));
    recorded = true;
    $("rsvp-button").disabled = false;
  } catch { $("load-status").textContent = "Event details unavailable. Retrying shortly."; $("load-status").hidden = false; }
}
const telegramInput = $("guest-telegram"), groupInput = $("guest-group");
function syncGroupOptIn() {
  groupInput.disabled = !telegramInput.value.trim() || !telegramInput.validity.valid;
  if (groupInput.disabled) groupInput.checked = false;
}
telegramInput.addEventListener("input", syncGroupOptIn);
syncGroupOptIn();
$("rsvp-form").addEventListener("submit", async event => {
  event.preventDefault();
  const name = $("guest-name").value.trim();
  const button = $("rsvp-button");
  button.disabled = true;
  try {
    render(await request({ action: "rsvp", name, telegram: telegramInput.value.trim(), groupOptIn: !groupInput.disabled && groupInput.checked }));
    $("rsvp-status").textContent = "You're confirmed! See you there.";
    $("rsvp-form").reset();
    syncGroupOptIn();
  } catch (error) { $("rsvp-status").textContent = error.message || "Unable to confirm. Try again."; }
  finally { button.disabled = false; }
});
refresh();
setInterval(refresh, 30000);
