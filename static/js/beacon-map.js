const period = document.querySelector("#beacon-period");
const summary = document.querySelector("#beacon-summary");
const destinations = document.querySelector("#beacon-destinations");
const mapElement = document.querySelector("#beacon-map");
const mapStatus = document.querySelector("#beacon-map-status");

// Pins represent city centers. Cruise and fallback destinations have no fixed point.
const cityCenters = new Map([
  ["Atlanta", [33.75, -84.39]],
  ["Augusta", [33.47, -81.97]],
  ["Salt Lake City", [40.76, -111.89]],
  ["London", [51.51, -0.13]],
  ["Manchester", [53.48, -2.24]],
]);
const format = new Intl.NumberFormat();
const scanCount = count => `${format.format(count)} ${count === 1 ? "scan" : "scans"}`;

async function showBeaconStats() {
  const response = await fetch(destinations.dataset.statsUrl);
  if (!response.ok) throw new Error("Could not load scan counts");
  const stats = await response.json();
  let map;
  let markers;

  if (window.L) {
    mapElement.hidden = false;
    map = L.map(mapElement, { scrollWheelZoom: false }).setView([42, -52], 3);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).on("tileerror", () => {
      mapStatus.textContent = "Map tiles are unavailable. Scan counts are listed below.";
    }).addTo(map);
    markers = L.featureGroup().addTo(map);
  } else {
    mapStatus.textContent = "Map unavailable. Scan counts are listed below.";
  }

  function render() {
    const counter = period.value;
    const visibleCities = stats.cities.filter(city => city[counter] > 0)
      .sort((a, b) => b[counter] - a[counter]);
    const pinnedCount = visibleCities.reduce((total, city) =>
      total + (cityCenters.has(city.name) ? city[counter] : 0), 0);
    summary.textContent = `${scanCount(stats.total[counter])} · ${format.format(stats.total[counter] - pinnedCount)} without a city pin`;
    destinations.replaceChildren();
    markers?.clearLayers();

    for (const city of visibleCities) {
      const label = `${city.name} · ${scanCount(city[counter])}`;
      const listItem = document.createElement("li");
      const details = document.createElement("details");
      const heading = document.createElement("summary");
      heading.textContent = label;
      details.append(heading);
      const venues = (city.venues ?? []).filter(venue => venue[counter] > 0);
      const breakdown = document.createElement(venues.length ? "ul" : "p");
      if (venues.length) {
        breakdown.className = "list-disc pl-6";
        for (const venue of venues) {
          const item = document.createElement("li");
          item.textContent = `${venue.name} · ${scanCount(venue[counter])}`;
          breakdown.append(item);
        }
      } else {
        breakdown.textContent = "Venue counts unavailable for this snapshot.";
      }
      details.append(breakdown);
      listItem.append(details);
      destinations.append(listItem);

      const center = cityCenters.get(city.name);
      if (markers && center) {
        const popup = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = label;
        popup.append(title, breakdown.cloneNode(true));
        L.marker(center, { alt: label, title: label }).bindPopup(popup).addTo(markers);
      }
    }

    if (stats.unmapped[counter] > 0) {
      const item = document.createElement("li");
      item.textContent = `Legacy/unmapped · ${scanCount(stats.unmapped[counter])}`;
      destinations.append(item);
    }
    if (markers?.getLayers().length) {
      map.fitBounds(markers.getBounds(), { maxZoom: 8, padding: [30, 30] });
    } else if (map) {
      map.setView([42, -52], 3);
    }
  }

  period.disabled = false;
  period.addEventListener("change", render);
  render();
}

showBeaconStats().catch(() => {
  summary.textContent = "Scan counts are unavailable right now.";
});
