const period = document.querySelector("#beacon-period");
const summary = document.querySelector("#beacon-summary");
const destinations = document.querySelector("#beacon-destinations");
const mapElement = document.querySelector("#beacon-map");
const mapStatus = document.querySelector("#beacon-map-status");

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

async function showBeaconStats() {
  const response = await fetch(destinations.dataset.statsUrl);
  if (!response.ok) throw new Error("Could not load scan counts");
  const stats = await response.json();
  const currentYear = new Date().getUTCFullYear();
  const yearOption = period.querySelector('option[value="year"]');
  yearOption.disabled = stats.allTimeCalendarYear !== currentYear;
  yearOption.textContent = yearOption.disabled
    ? `Current year (${currentYear}) unavailable`
    : `Current year (${currentYear})`;
  let map;
  let markers;
  let pawIcon;

  if (window.L) {
    mapElement.hidden = false;
    map = L.map(mapElement, { scrollWheelZoom: false }).setView([42, -52], 3);
    pawIcon = L.divIcon({
      className: "beacon-paw-pin",
      html: '<span class="beacon-paw-print" aria-hidden="true"></span>',
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -15],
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

  function render() {
    // The first calendar year's totals are the same as the lifetime totals.
    const counter = "all";
    const visibleCities = stats.cities.filter(city => city[counter] > 0)
      .sort((a, b) => b[counter] - a[counter]);
    let pinnedCount = 0;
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
          const label = `${venue.name} · ${scanCount(venue[counter])}`;
          const location = venueLocations[city.name]?.[venue.name];
          item.textContent = label;
          if (location) {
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
      } else {
        breakdown.textContent = "Venue counts unavailable for this snapshot.";
      }
      details.append(breakdown);
      listItem.append(details);
      destinations.append(listItem);
    }

    if (stats.unmapped[counter] > 0) {
      const item = document.createElement("li");
      item.textContent = `Legacy/unmapped · ${scanCount(stats.unmapped[counter])}`;
      destinations.append(item);
    }
    const scope = period.value === "year" ? String(currentYear) : "All time";
    summary.textContent = `${scope}: ${scanCount(stats.total[counter])} · ${format.format(stats.total[counter] - pinnedCount)} without a venue pin`;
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
