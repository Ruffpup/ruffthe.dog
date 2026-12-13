import { readFile, writeFile } from "node:fs/promises";

const output = new URL("../static/data/beacon-map.json", import.meta.url);
const rowPattern = /^(.*?)\s+(\d+)\s+(\d+)\s*$/;

function readPair(report, allLabel, sessionLabel) {
  const readCount = label => {
    const match = report.match(new RegExp(`^${label}\\s*:\\s*(\\d+)[ \\t]*$`, "m"));
    if (!match) throw new Error(`Missing ${label} in the Telegram report.`);
    return Number(match[1]);
  };
  return { all: readCount(allLabel), session: readCount(sessionLabel) };
}

function parseRows(section) {
  return section.trim().split(/\r?\n/).slice(2).map(line => {
    const match = line.match(rowPattern);
    if (!match) throw new Error(`Could not read a counter row: ${line}`);
    const [, label, all, session] = match;
    return {
      name: label.trim().replace(/^\S+\s+/, ""),
      all: Number(all),
      session: Number(session),
    };
  });
}

function parseReport(report) {
  const sections = report.replace(/\r\n/g, "\n").split(/^(?:CITY|VENUE|EVENT)[ \t]*$/m);
  if (sections.length !== 4) throw new Error("Copy the full /stats message, including CITY, VENUE, and EVENT.");
  const [header, citySection, venueSection] = sections;
  const total = readPair(header, "All-time total", "Session total");
  const unmapped = readPair(header, "Legacy/unmapped", "Session unmapped");
  const cities = parseRows(citySection).map(city => ({ ...city, venues: [] }));
  const citiesByName = new Map(cities.map(city => [city.name, city]));

  for (const { name, ...counts } of parseRows(venueSection)) {
    const [cityName, venueName] = name.split(" → ");
    const city = citiesByName.get(cityName);
    if (!city || !venueName) throw new Error(`Could not match venue to a city: ${name}`);
    city.venues.push({ name: venueName, ...counts });
  }

  for (const period of ["all", "session"]) {
    const mappedCount = cities.reduce((sum, city) => sum + city[period], 0);
    if (total[period] !== mappedCount + unmapped[period]) {
      throw new Error(`The ${period} city counts do not match the report total.`);
    }
  }
  if (!cities.length || cities.some(city => !city.venues.length)) {
    throw new Error("The report is missing city or venue rows.");
  }
  return { total, unmapped, cities };
}

try {
  const inputPath = process.argv[2];
  if (!inputPath) throw new Error("Usage: node scripts/import-beacon-stats.mjs <report.txt>");
  const report = await readFile(inputPath, "utf8");
  const stats = parseReport(report);
  await writeFile(output, `${JSON.stringify(stats, null, 2)}\n`);
  console.log(`Updated static/data/beacon-map.json with ${stats.total.all} all-time scans.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
