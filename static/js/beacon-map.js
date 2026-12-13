const period = document.querySelector("#beacon-period");
const summary = document.querySelector("#beacon-summary");
const destinations = document.querySelector("#beacon-destinations");
const mapElement = document.querySelector("#beacon-map");
const mapStatus = document.querySelector("#beacon-map-status");
const mapLegend = document.querySelector("#beacon-map-legend");
const updated = document.querySelector("#beacon-updated");
const shortcuts = document.querySelector("#beacon-city-shortcuts");

const cityCenters = {
  Atlanta: [33.75, -84.39],
  Augusta: [33.47, -81.97],
  London: [51.51, -0.13],
  Manchester: [53.48, -2.24],
  "Salt Lake City": [40.76, -111.89],
};
// Keys match the city and venue labels in the Telegram report.
const venueLocations = {
  Atlanta: {
    "Eagle Atlanta": [33.796069, -84.371018],
    "River's Edge": [34.18923, -82.95055],
    Heretic: [33.811491, -84.355359],
    // Furry Weekend Atlanta's Marriott Marquis venue.
    "Atlanta Conventions": [33.761585, -84.385612],
  },
  Augusta: {
    "Parliament Resort": [33.454, -81.969367],
  },
  London: {
    "Central Station Public House": [51.5334, -0.1204],
    Comptons: [51.5126, -0.1326],
    "The Duke of Wellington": [51.51232, -0.13313],
    "Eagle London": [51.48633, -0.11933],
    "Royal Vauxhall Tavern": [51.4863, -0.1218],
    "The Steel Yard": [51.51012, -0.09037],
  },
  Manchester: {
    "Manchester Eagle": [53.477646, -2.236817],
  },
  "Salt Lake City": {
    "Club Try-Angles": [40.749755, -111.898094],
  },
};
const format = new Intl.NumberFormat();
const scanCount = count => `${format.format(count)} ${count === 1 ? "scan" : "scans"}`;

async function loadStats(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load scan counts");
  const stats = await response.json();
  if (!Array.isArray(stats.cities) || !stats.total || !stats.unmapped) {
    throw new Error("Invalid scan counts");
  }
  return stats;
}

async function showBeaconStats() {
  let stats = await loadStats(destinations.dataset.liveUrl)
    .catch(() => loadStats(destinations.dataset.statsUrl));
  const yearOption = period.querySelector('input[value="year"]');
  let activeCity = "";
  let map;
  let markers;
  let pawIcon;
  let cityIcon;

  if (window.L) {
    mapElement.hidden = false;
    mapLegend.hidden = false;
    map = L.map(mapElement, { scrollWheelZoom: false }).setView([42, -52], 3);
    pawIcon = L.divIcon({
      className: "beacon-paw-pin",
      html: '<span class="beacon-paw-print" aria-hidden="true"></span>',
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -15],
    });
    cityIcon = L.divIcon({
      className: "beacon-paw-pin beacon-city-pin",
      html: '<span aria-hidden="true">•</span>',
      iconSize: [22, 22],
      iconAnchor: [11, 11],
      popupAnchor: [0, -11],
    });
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

  function render(resetView = false) {
    const currentYear = new Date().getUTCFullYear();
    yearOption.disabled = (stats.year ?? stats.allTimeCalendarYear) !== currentYear;
    if (yearOption.disabled && yearOption.checked) {
      period.querySelector('input[value="all"]').checked = true;
    }
    yearOption.labels[0].textContent = yearOption.disabled
      ? `Current year (${currentYear}) unavailable`
      : `Current year (${currentYear})`;
    const counter = yearOption.checked && stats.year ? "year" : "all";
    const visibleCities = stats.cities.filter(city => city[counter] > 0)
      .sort((a, b) => b[counter] - a[counter]);
    const cityPoints = new Map();
    let pinnedCount = 0;
    destinations.replaceChildren();
    markers?.clearLayers();

    for (const city of visibleCities) {
      const points = [];
      const label = `${city.name} · ${scanCount(city[counter])}`;
      const listItem = document.createElement("li");
      const details = document.createElement("details");
      const heading = document.createElement("summary");
      heading.textContent = label;
      details.append(heading);
      const venues = (city.venues ?? []).filter(venue => venue[counter] > 0);
      const cityOnly = Math.max(0, city[counter] - venues.reduce((total, venue) => total + venue[counter], 0));
      const breakdown = document.createElement("ul");
      if (venues.length || cityOnly) {
        breakdown.className = "list-disc pl-6";
        for (const venue of venues) {
          const item = document.createElement("li");
          const label = `${venue.name} · ${scanCount(venue[counter])}`;
          const location = venueLocations[city.name]?.[venue.name];
          item.textContent = label;
          if (location) {
            points.push(location);
            pinnedCount += venue[counter];
            if (markers) {
              const popup = document.createElement("div");
              const title = document.createElement("strong");
              title.textContent = label;
              popup.append(title);
              const events = (venue.events ?? []).filter(event => event[counter] > 0)
                .sort((a, b) => b[counter] - a[counter]);
              if (events.length) {
                const eventList = document.createElement("ul");
                eventList.className = "list-disc pl-4";
                for (const event of events) {
                  const eventItem = document.createElement("li");
                  eventItem.textContent = `${event.name} · ${scanCount(event[counter])}`;
                  eventList.append(eventItem);
                }
                popup.append(eventList);
              }
              const marker = L.marker(location, { icon: pawIcon, title: label })
                .bindPopup(popup)
                .addTo(markers);
              marker.getElement()?.setAttribute("aria-label", label);
              const button = document.createElement("button");
              button.type = "button";
              button.className = "underline";
              button.textContent = label;
              button.addEventListener("click", () => {
                map.setView(location, 17);
                marker.openPopup();
                mapElement.scrollIntoView({ block: "center" });
                marker.getElement()?.focus({ preventScroll: true });
              });
              item.replaceChildren(button);
            }
          }
          breakdown.append(item);
        }
        if (cityOnly) {
          const item = document.createElement("li");
          item.textContent = `City only · ${scanCount(cityOnly)}`;
          breakdown.append(item);
          const center = cityCenters[city.name];
          if (center) {
            points.push(center);
            pinnedCount += cityOnly;
            if (markers) {
              const label = `${city.name} · ${scanCount(cityOnly)} without a venue`;
              const popup = document.createElement("strong");
              popup.textContent = label;
              const marker = L.marker(center, { icon: cityIcon, title: label })
                .bindPopup(popup)
                .addTo(markers);
              marker.getElement()?.setAttribute("aria-label", label);
            }
          }
        }
      }
      details.append(breakdown);
      listItem.append(details);
      destinations.append(listItem);
      if (points.length) cityPoints.set(city.name, points);
    }

    if (stats.unmapped[counter] > 0) {
      const item = document.createElement("li");
      item.textContent = `Legacy/unmapped · ${scanCount(stats.unmapped[counter])}`;
      destinations.append(item);
    }
    const scope = yearOption.checked ? String(currentYear) : "All time";
    summary.textContent = `${scope}: ${scanCount(stats.total[counter])} · ${format.format(stats.total[counter] - pinnedCount)} without a map pin`;
    if (map) {
      if (!cityPoints.has(activeCity)) activeCity = "";
      shortcuts.hidden = !cityPoints.size;
      shortcuts.replaceChildren();
      const setView = city => {
        if (cityPoints.has(city)) {
          map.fitBounds(cityPoints.get(city), { maxZoom: 15, padding: [30, 30] });
        } else if (markers.getLayers().length) {
          map.fitBounds(markers.getBounds(), { maxZoom: 8, padding: [30, 30] });
        } else {
          map.setView([42, -52], 3);
        }
      };
      for (const city of ["", ...cityPoints.keys()]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "beacon-city-shortcut";
        button.textContent = city || "Show all";
        button.setAttribute("aria-pressed", String(city === activeCity));
        button.addEventListener("click", () => {
          activeCity = city;
          for (const control of shortcuts.children) {
            control.setAttribute("aria-pressed", String(control === button));
          }
          setView(city);
        });
        shortcuts.append(button);
      }
      if (resetView) setView(activeCity);
    }
  }

  function showUpdateTime(failed = false) {
    if (!stats.updatedAt) {
      updated.textContent = "Showing the saved scan snapshot while live counts are unavailable.";
      return;
    }
    const time = new Date(stats.updatedAt).toLocaleString();
    updated.textContent = `${failed ? "Live refresh unavailable. " : ""}Last updated ${time}`;
  }

  period.disabled = false;
  period.addEventListener("change", () => render(true));
  render(true);
  showUpdateTime();
  setInterval(async () => {
    try {
      const next = await loadStats(destinations.dataset.liveUrl);
      const changed = next.year !== stats.year || JSON.stringify(next.cities) !== JSON.stringify(stats.cities)
        || JSON.stringify(next.total) !== JSON.stringify(stats.total);
      stats = next;
      if (changed) render();
      showUpdateTime();
    } catch {
      showUpdateTime(true);
    }
  }, 60000);
}

showBeaconStats().catch(() => {
  summary.textContent = "Scan counts are unavailable right now.";
});
