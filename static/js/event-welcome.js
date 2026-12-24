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
function render(s) {
  $("visit-count").textContent = fmt.format(s.visits);
  $("guest-count").textContent = fmt.format(s.confirmed);
  showText("welcome-message", s.message);
  showText("location-name", s.location);
  showText("location-address", s.address);
  showText("location-room", s.room ? `Room: ${s.room}` : "");
  $("location-unset").hidden = Boolean(s.location || s.address || s.room || s.pin);
  const map = $("location-map"), directions = $("directions");
  if (s.pin && Number.isFinite(s.pin.lat) && Number.isFinite(s.pin.lon)) {
    const { lat, lon } = s.pin;
    const bbox = [Math.max(-180, lon-.008), Math.max(-90, lat-.006), Math.min(180, lon+.008), Math.min(90, lat+.006)].join(",");
    const src = `https://www.openstreetmap.org/export/embed.html?${new URLSearchParams({ bbox, layer: "mapnik", marker: `${lat},${lon}` })}`;
    if (map.getAttribute("src") !== src) map.src = src;
    map.hidden = false;
  } else { map.hidden = true; map.removeAttribute("src"); }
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
